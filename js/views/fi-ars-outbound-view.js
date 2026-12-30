/* Solari ERP — ARS Outbound Final Inspection 3-Pane Flight Deck View (YGD-134)
 * Rendered when Agent Workspace -> Final Inspection -> ARS Outbound is active.
 */
(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  Solari.Views = Solari.Views || {};

  var arsUi = {
    filter: '0calls', // all | 0calls | 2nd | 3rd | blocked | scheduled
    search: '',
    activeJobId: '',
    queueCollapsed: false,
    centerTab: 'bluebook', // bluebook | tools
    outreachTab: 'checklist', // script | checklist
    selectedDisp: 'Scheduled',
    // Per-job ephemeral flight-deck state
    gateBlueBook: false,
    gatePortalChecked: false,
    gateLadderChecked: false,
    doubleDialCount: 0,
    // 8-point live call checklist
    chkIdentity: false,
    chkTenant: false,
    tenantName: '',
    tenantPhone: '',
    chkPortalDate: false,
    scheduledDate: '',
    chkLadder: false,
    chkGateCode: false,
    gateCode: '',
    chkWholeDay: false,
    chkConfirmChannel: false,
    confirmChannel: 'SMS',
    verifiedEmail: '',
    chkPrintedPermits: false,
    queuePermitEmail: false,
    textlineSent: true,
    customNote: '',
    // QR Decoder UI state
    qrExpanded: false,
    qrDecoding: false,
    qrStatusMsg: '',
    qrLastValue: '',
    qrEngine: '',
    // Gemini Portal Navigation state
    geminiLoading: false,
    geminiError: '',
    geminiTransientGuide: null,
    // Jurisdiction Override popover
    jurOverrideOpen: false,
    // Batch Import modal state
    batchPasteText: '',
    batchFileName: '',
    batchPreview: null
  };

  function isPreviouslyContacted(job) {
    if (!job) return false;
    var st = String(job.queueStatus || 'Queued');
    return Boolean(
      Number(job.completedAt) > 0 ||
      Number(job.numberOfCalls || 0) > 0 ||
      (job.lastDisposition && job.lastDisposition !== 'New') ||
      (st !== 'Queued' && st !== 'In Progress')
    );
  }

  function formatShortStamp(ms) {
    if (!ms) return '';
    try {
      return new Date(Number(ms)).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    } catch (e) {
      return '';
    }
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function resetJobFormState(job) {
    arsUi.gateBlueBook = false;
    arsUi.gatePortalChecked = false;
    arsUi.gateLadderChecked = false;
    arsUi.doubleDialCount = 0;
    arsUi.chkIdentity = false;
    arsUi.chkTenant = Boolean(job && job.tenant && (job.tenant.name || job.tenant.phone));
    arsUi.tenantName = (job && job.tenant && job.tenant.name) || '';
    arsUi.tenantPhone = (job && job.tenant && job.tenant.phone) || '';
    arsUi.chkPortalDate = Boolean(job && job.scheduledDate);
    arsUi.scheduledDate = (job && job.scheduledDate) || '';
    arsUi.chkLadder = false;
    arsUi.chkGateCode = false;
    arsUi.gateCode = '';
    arsUi.chkWholeDay = false;
    arsUi.chkConfirmChannel = false;
    arsUi.confirmChannel = 'SMS';
    arsUi.verifiedEmail = (job && job.email) || '';
    arsUi.chkPrintedPermits = false;
    arsUi.queuePermitEmail = false;
    arsUi.textlineSent = true;
    arsUi.customNote = (job && job.callNote) || '';
    arsUi.selectedDisp = 'Scheduled';
    arsUi.qrLastValue = (job && job.decodedQrUrl) || '';
    arsUi.qrStatusMsg = '';
    arsUi.qrEngine = '';
    arsUi.geminiLoading = false;
    arsUi.geminiError = '';
    arsUi.geminiTransientGuide = null;
    arsUi.jurOverrideOpen = false;
  }

  function getFilteredArsJobs(state) {
    var all = (state && Array.isArray(state.fiOutboundQueue)) ? state.fiOutboundQueue : [];
    var f = arsUi.filter || '0calls';
    if (f === 'worked' || f === 'scheduled') {
      f = '0calls';
      arsUi.filter = '0calls';
    }
    var q = String(arsUi.search || '').trim().toLowerCase();

    var matched = all.filter(function (j) {
      if (!j || !j.jobNumber) return false;
      if (Solari.Store && Solari.Store.isExcludedRiversideRow && Solari.Store.isExcludedRiversideRow(j)) return false;
      if (Number(j.completedAt) > 0 || Boolean(j.completedById)) return false;
      var calls = Number(j.numberOfCalls || 0);
      var st = String(j.queueStatus || 'Queued');

      if (f === '0calls') {
        if (calls !== 0 || st === 'Scheduled' || st === 'Scheduled by Other' || st === 'Portal Blocked') return false;
      } else if (f === '2nd') {
        if (calls !== 1 && st !== '2nd Call') return false;
      } else if (f === '3rd') {
        if (calls < 2 && st !== 'Certified Mail' && st !== '3rd Call') return false;
      } else if (f === 'blocked') {
        if (st !== 'Portal Blocked') return false;
      }

      if (q) {
        var hay = [
          j.jobNumber, j.homeowner, j.company, j.assignedCity, j.streetAddress,
          j.permitNumber, j.jobType, j.tagName, j.state, j.lastDisposition, j.completedByName
        ].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    // In 'All' view, keep unworked contacts at the top
    if (f === 'all') {
      matched.sort(function (a, b) {
        var aDone = isPreviouslyContacted(a) ? 1 : 0;
        var bDone = isPreviouslyContacted(b) ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return Number(a.numberOfCalls || 0) - Number(b.numberOfCalls || 0);
      });
    }
    return matched;
  }

  function getCompletedArsLedgerCount(state) {
    var logs = (state && Array.isArray(state.workspaceLogs)) ? state.workspaceLogs : [];
    var cnt = 0;
    for (var i = 0; i < logs.length; i++) {
      var l = logs[i];
      if (!l || l.workflowId !== 'ipermit-final-inspection') continue;
      if (l.fiTrack === 'ars-outbound' || l.subWorkflow === 'outbound' || /^\[(ARS Outbound|Outbound CA)/i.test(String(l.notes || ''))) {
        cnt++;
      }
    }
    return cnt;
  }

  function getArsCounts(state) {
    var all = (state && Array.isArray(state.fiOutboundQueue)) ? state.fiOutboundQueue : [];
    var c = { all: 0, zero: 0, second: 0, third: 0, blocked: 0, ledger: getCompletedArsLedgerCount(state) };
    all.forEach(function (j) {
      if (!j || !j.jobNumber) return;
      if (Solari.Store && Solari.Store.isExcludedRiversideRow && Solari.Store.isExcludedRiversideRow(j)) return;
      if (Number(j.completedAt) > 0 || Boolean(j.completedById)) return;
      c.all++;
      var calls = Number(j.numberOfCalls || 0);
      var st = String(j.queueStatus || 'Queued');
      if (calls === 0 && st !== 'Scheduled' && st !== 'Scheduled by Other' && st !== 'Portal Blocked') c.zero++;
      if (calls === 1 || st === '2nd Call') c.second++;
      if (calls >= 2 || st === 'Certified Mail' || st === '3rd Call') c.third++;
      if (st === 'Portal Blocked') c.blocked++;
    });
    return c;
  }

  function getActiveJob(state, filtered) {
    var all = (state && Array.isArray(state.fiOutboundQueue)) ? state.fiOutboundQueue : [];
    var found = null;
    if (arsUi.activeJobId) {
      found = all.find(function (j) { return j && j.id === arsUi.activeJobId; }) || null;
    }
    if (!found && filtered && filtered.length) {
      // Prefer first unworked contact if available so previously completed contacts never auto-reopen
      found = filtered.find(function (j) { return !isPreviouslyContacted(j); }) || filtered[0];
      arsUi.activeJobId = found.id;
      resetJobFormState(found);
    } else if (!found && all.length) {
      found = all.find(function (j) { return !isPreviouslyContacted(j); }) || all[0];
      arsUi.activeJobId = found.id;
      resetJobFormState(found);
    }
    return found;
  }

  function buildCurrentIpNote(job) {
    if (!job || !Solari.ArsOutbound || !Solari.ArsOutbound.buildStandardizedIpNote) return '';
    return Solari.ArsOutbound.buildStandardizedIpNote(arsUi.selectedDisp, job, {
      doubleDial: arsUi.doubleDialCount >= 2,
      phoneUsed: arsUi.chkTenant && arsUi.tenantPhone ? arsUi.tenantPhone : (job.phone || ''),
      isTenant: arsUi.chkTenant,
      tenantName: arsUi.tenantName,
      tenantPhone: arsUi.tenantPhone,
      scheduledDate: arsUi.scheduledDate,
      ladderConfirmed: arsUi.chkLadder,
      gateCode: arsUi.gateCode,
      confirmChannel: arsUi.confirmChannel,
      verifiedEmail: arsUi.verifiedEmail,
      queuePermitEmail: arsUi.queuePermitEmail,
      textlineSent: arsUi.textlineSent,
      customNote: arsUi.customNote
    });
  }

  function renderArsFlightDeck(state, emp, currentProj, opts) {
    var options = opts || {};
    var counts = getArsCounts(state);
    var filtered = getFilteredArsJobs(state);
    var job = getActiveJob(state, filtered);
    var telemetry = (Solari.Store && Solari.Store.getArsOutboundTelemetry)
      ? Solari.Store.getArsOutboundTelemetry()
      : { dailyTarget: 25, dailyCount: 0, velocityPerHr: 0, certMailCount: 0, rcLastPingAt: Date.now(), geminiPortalGuideCache: {} };

    var quotaPct = Math.min(100, Math.round((telemetry.dailyCount / Math.max(1, telemetry.dailyTarget)) * 100));
    var quotaMet = telemetry.dailyCount >= telemetry.dailyTarget;
    var rcElapsedMin = Math.max(0, Math.floor((Date.now() - Number(telemetry.rcLastPingAt || Date.now())) / 60000));
    var rcStale = rcElapsedMin >= 15;

    var codebook = (Solari.Views.Workspace && Solari.Views.Workspace.getCombinedFiCodebook)
      ? Solari.Views.Workspace.getCombinedFiCodebook()
      : { cities: [], contractors: [] };
    var atSyncMeta = (Solari.Views.Workspace && Solari.Views.Workspace.getFiAirtableSyncMeta)
      ? Solari.Views.Workspace.getFiAirtableSyncMeta()
      : { isLive: false, loading: false, loaded: false, error: '', syncedClock: '', cityCount: codebook.cities.length, contractorCount: codebook.contractors.length };

    // Always auto-trigger live Airtable sync on ARS Outbound load (matches Standard Final Inspection)
    if (Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled() &&
        !atSyncMeta.loaded && !atSyncMeta.loading &&
        Solari.Views.Workspace && Solari.Views.Workspace.fetchLiveFiAirtable) {
      Solari.Views.Workspace.fetchLiveFiAirtable(false, { silent: true });
    }

    // Resolve Automated City/County & Final Scheduling Portal for Active Job
    var jur = null;
    var blueBook = null;
    var jurKey = '';
    var activeGuide = null;
    if (job && Solari.ArsOutbound) {
      jur = job.jurisdictionOverride
        ? Object.assign({ confidence: 'Manual Override', overridden: true }, job.jurisdictionOverride)
        : Solari.ArsOutbound.resolveJurisdictionFromAddress(job.streetAddress, job.assignedCity, job.state, job.zip, job.jobType, codebook.cities);
      blueBook = Solari.ArsOutbound.resolveFinalSchedulingPortal(jur, job, codebook);
      jurKey = String(blueBook.jurisdiction || jur.airtableLookupKey || '').trim().toLowerCase();
      var cachedGuide = (telemetry.geminiPortalGuideCache && telemetry.geminiPortalGuideCache[jurKey]) || null;
      activeGuide = cachedGuide || arsUi.geminiTransientGuide || null;
    }

    // =========================================================================
    // TOP COMMAND & TELEMETRY BAR (Sticky 56px)
    // =========================================================================
    var topBarHtml =
      '<header class="ars-topbar">' +
        '<div class="ars-topbar-left">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-exit">&larr; Exit</button>' +
          '<div class="ars-brand-wrap">' +
            '<span class="ars-brand-title">Final Inspection — ARS Outbound</span>' +
            '<span class="ars-rel-badge">v82-qa</span>' +
          '</div>' +
          '<select id="ws-fi-subworkflow" class="select ars-wf-sel" aria-label="Final Inspection Mode">' +
            '<option value="standard">Standard Final Inspection</option>' +
            '<option value="outbound" selected>📞 ARS Outbound (' + counts.zero + ')</option>' +
          '</select>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="client-reporting" data-report-wf-id="' + esc((currentProj && currentProj.id) || 'ipermit-final-inspection') + '" data-report-client="iPermit">📊 Reporting</button>' +
        '</div>' +
        '<div class="ars-topbar-center">' +
          '<div class="ars-quota-pill' + (quotaMet ? ' is-met' : '') + '" title="Daily ARS Outbound Quota Target: ' + telemetry.dailyTarget + '+ jobs">' +
            '<span class="ars-quota-lbl tabular"><strong>' + telemetry.dailyCount + '</strong> / ' + telemetry.dailyTarget + ' ARS</span>' +
            '<span class="ars-quota-track"><span class="ars-quota-fill" style="width:' + quotaPct + '%;"></span></span>' +
          '</div>' +
          '<div class="ars-metric-pill tabular" title="Live session disposition velocity">' +
            '<span>⚡</span><strong>' + Number(telemetry.velocityPerHr || 0).toFixed(1) + '</strong><span class="muted">jobs/hr</span>' +
          '</div>' +
          '<button type="button" class="ars-metric-pill' + (telemetry.certMailCount > 0 ? ' is-alert' : '') + ' tabular" data-action="ars-filter" data-filter="3rd" title="Jobs at Call #3 ready for Certified Mail escalation">' +
            '<span>✉️</span><strong>' + telemetry.certMailCount + '</strong><span>Cert Mail</span>' +
          '</button>' +
        '</div>' +
        '<div class="ars-topbar-right">' +
          (Solari.RingCentral && Solari.RingCentral.renderTopPill ? Solari.RingCentral.renderTopPill() : '') +
          '<button type="button" id="ars-rc-heartbeat" class="ars-rc-pill ' + (rcStale ? 'is-stale' : 'is-live') + '" data-action="ars-rc-ping" title="Click to confirm RingCentral presence &amp; reset 15-min timer">' +
            '<span class="ars-rc-dot"></span>' +
            '<span class="tabular">' + (rcStale ? 'Ping RingCentral — JJ Monitoring' : ('RC Active · ' + (rcElapsedMin === 0 ? 'just now' : (rcElapsedMin + 'm ago')))) + '</span>' +
          '</button>' +
          (function () {
            var canEdArs = Boolean(Solari.Store && Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp());
            var pendArs = ((state && state.ledgerCorrectionRequests) || []).filter(function (r) {
              return r && r.status === 'Pending' && r.ledgerType === 'ars-outbound' && (canEdArs || (emp && r.requestedById === emp.id));
            }).length;
            if (!canEdArs && pendArs === 0) return '';
            return '<button type="button" class="btn ' + (pendArs > 0 ? 'btn-primary' : 'btn-secondary') + ' btn-xs" data-action="ws-open-correction-queue" data-ledger-type="ars-outbound">📝 Corrections (' + pendArs + ')</button>';
          })() +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-ars-open-ledger-modal" title="Open ARS Outbound Queue &amp; Worked Ledger">📋 Ledger (' + counts.ledger + ')</button>' +
        '</div>' +
      '</header>';

    // =========================================================================
    // LEFT PANE — ARS OUTBOUND JOB QUEUE (300px)
    // =========================================================================
    var filterPills = [
      { id: 'all', lbl: 'All', cnt: counts.all },
      { id: '0calls', lbl: '0 Calls', cnt: counts.zero },
      { id: '2nd', lbl: '2nd Call', cnt: counts.second },
      { id: '3rd', lbl: '3rd / Mail', cnt: counts.third },
      { id: 'blocked', lbl: 'Blocked', cnt: counts.blocked }
    ].map(function (fp) {
      return '<button type="button" class="ars-q-pill' + (arsUi.filter === fp.id ? ' active' : '') + '" data-action="ars-filter" data-filter="' + fp.id + '">' +
        esc(fp.lbl) + ' <span class="tabular">' + fp.cnt + '</span>' +
      '</button>';
    }).join('');

    var queueCardsHtml = filtered.slice(0, 80).map(function (item) {
      var isActive = job && job.id === item.id;
      var calls = Number(item.numberOfCalls || 0);
      var callCls = calls === 0 ? 'is-zero' : (calls === 1 ? 'is-two' : 'is-three');
      var callLbl = calls === 0 ? '0 Calls' : (calls === 1 ? '2nd Call' : (calls === 2 ? '3rd Call' : (calls + ' Calls')));
      var st = String(item.queueStatus || 'Queued');
      var stDotCls = st === 'Scheduled' || st === 'Scheduled by Other' ? 'is-green'
        : (st === 'Portal Blocked' || st === 'Certified Mail' || st === 'Mail Certified Letter' ? 'is-red' : 'is-blue');
      var isCombo = /\bcombo\b|electrical.*mechanical|mechanical.*electrical/i.test(String(item.jobType || ''));
      var hasOutage = /lake forest park/i.test(String(item.assignedCity || '') + ' ' + String(item.streetAddress || ''));
      var isDup = Boolean(item.isDuplicateAccount || item.duplicateOf);
      var shortCompany = String(item.company || 'ARS').replace(/\s*\([^)]*\)\s*/g, '').trim();
      var stateTag = item.state || ((String(item.streetAddress || '').match(/,\s*([A-Z]{2})\b/i) || [])[1] || 'CA').toUpperCase();

      var isDone = isPreviouslyContacted(item);
      var lastDispLabel = String(item.lastDisposition || (st !== 'Queued' ? st : '') || '').trim();
      var doneStamp = item.completedAt ? formatShortStamp(item.completedAt) : '';

      return '<button type="button" class="ars-q-card' + (isActive ? ' is-active' : '') + (isDone ? ' is-completed' : '') + '" data-action="ars-select-job" data-job-id="' + esc(item.id) + '">' +
        '<div class="ars-q-card-top">' +
          '<span class="ars-q-jobnum tabular">' + (isDone ? '✓ ' : '') + '#' + esc(item.jobNumber) + '</span>' +
          '<span style="display:inline-flex; align-items:center; gap:5px;">' +
            '<span class="ars-call-pill ' + callCls + '">' + esc(callLbl) + '</span>' +
            '<span class="ars-st-dot ' + stDotCls + '" title="' + esc(st) + '"></span>' +
          '</span>' +
        '</div>' +
        '<div class="ars-q-ho">' + esc(item.homeowner || 'Unknown Homeowner') + '</div>' +
        '<div class="ars-q-co">' + esc(shortCompany) + '</div>' +
        (isDone
          ? '<div class="ars-q-worked-line">' +
              '<span class="ars-mini-badge ' + (st === 'Scheduled' || st === 'Scheduled by Other' ? 'is-green' : 'is-indigo') + '">✓ ' + esc(lastDispLabel || 'Contacted') + '</span>' +
              (item.completedByName ? '<span class="muted" style="font-size:10px;">' + esc(item.completedByName.split(' ')[0]) + (doneStamp ? (' · ' + esc(doneStamp)) : '') + '</span>' : '') +
            '</div>'
          : '') +
        '<div class="ars-q-foot">' +
          '<span class="ars-q-city">' + esc(item.assignedCity || 'Unknown') + ', ' + esc(stateTag) + '</span>' +
          '<span class="ars-q-badges">' +
            (isDup ? '<span class="ars-mini-badge is-red">Dup Acct</span>' : '') +
            (item.hasQrPermit ? '<span class="ars-mini-badge is-indigo">QR Permit</span>' : '') +
            (hasOutage ? '<span class="ars-mini-badge is-amber">Outage</span>' : '') +
            (isCombo ? '<span class="ars-mini-badge is-purple">Combo</span>' : '') +
          '</span>' +
        '</div>' +
      '</button>';
    }).join('');

    var leftPaneHtml =
      '<aside class="ars-left-pane' + (arsUi.queueCollapsed ? ' is-collapsed' : '') + '">' +
        '<div class="ars-pane-head">' +
          '<div>' +
            '<strong>ARS Outbound Queue</strong>' +
            '<span class="muted tabular" style="font-size:11px; margin-left:6px;">' + filtered.length + ' jobs</span>' +
          '</div>' +
          '<div style="display:flex; align-items:center; gap:4px;">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-open-followup-modal" title="View completed jobs in Ledger">📋 ' + counts.ledger + '</button>' +
            '<button type="button" class="btn-ghost btn-xs" data-action="ars-toggle-queue" title="Collapse or expand queue">' + (arsUi.queueCollapsed ? '▸' : '◂') + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="ars-q-controls">' +
          '<input id="ars-q-search" class="input" type="search" placeholder="Job #, Homeowner, Contractor, City, Permit #..." value="' + esc(arsUi.search) + '" autocomplete="off" />' +
          '<div class="ars-q-pills">' + filterPills + '</div>' +
        '</div>' +
        '<div class="ars-q-list">' +
          (queueCardsHtml || '<div class="empty-state" style="padding:24px 12px;">No ARS Outbound jobs match this filter.<div class="muted" style="margin-top:6px; font-size:11px;">Ask your Supervisor to import the latest IPP batch from Operations Hub.</div></div>') +
        '</div>' +
      '</aside>';

    // =========================================================================
    // CENTER PANE — ACTIVE JOB FLIGHT DECK (Flexible 1fr)
    // Hierarchy:
    //   1. Job Header + Auto-Detected City/County Strip + Conditional Alert Banners
    //   2. Embedded Airtable Blue Book & Contractor Notes (ABOVE Pre-Call Gate)
    //   3. Pre-Call Verification Gate (BELOW Blue Book & Contractor Notes)
    //   4. Built-In Direct QR Code Decoder (QR-to-Link)
    //   5. Gemini Portal Navigation Assistant (Where to Schedule)
    // =========================================================================
    var centerPaneHtml = '';
    if (!job) {
      centerPaneHtml =
        '<section class="ars-center-pane">' +
          '<div class="empty-state" style="padding:48px 20px;">Select a job from the ARS Outbound queue to begin.</div>' +
        '</section>';
    } else {
      var permitsArr = Array.isArray(job.permitsUploaded) && job.permitsUploaded.length
        ? job.permitsUploaded
        : [String(job.jobType || 'Final Permit')];
      var site = blueBook.finalSchedulingSite;
      var runnerMismatch = blueBook.runnerOnPermit && blueBook.airtableLogin &&
        blueBook.runnerOnPermit.toLowerCase() !== blueBook.airtableLogin.toLowerCase() &&
        blueBook.runnerOnPermit.indexOf('N/A') === -1;
      var gateReadyToCall = Boolean(arsUi.gatePortalChecked);

      var secondaryPortalHtml = site.secondaryPortal
        ? '<div class="ars-secondary-portal">' +
            '<div>' +
              '<span class="ars-method-badge is-purple">Combo / Secondary Portal</span> ' +
              '<strong>' + esc(site.secondaryPortal.siteName) + '</strong>' +
              '<div class="muted" style="font-size:11px; margin-top:2px;">' + esc(site.secondaryPortal.specialRule) + '</div>' +
            '</div>' +
            '<a href="' + esc(site.secondaryPortal.directScheduleUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs">Launch WA L&amp;I ↗</a>' +
          '</div>'
        : '';

      var geminiStepsHtml = '';
      if (arsUi.geminiLoading) {
        geminiStepsHtml = '<div class="ars-gemini-loading">✨ Gemini is analyzing ' + esc(jur.city) + ' (' + esc(site.siteName) + ') click path &amp; Blue Book rules…</div>';
      } else if (activeGuide && Array.isArray(activeGuide.steps) && activeGuide.steps.length) {
        geminiStepsHtml =
          '<div class="ars-gemini-body">' +
            '<div class="ars-gemini-meta">' +
              '<span class="ars-mini-badge is-indigo">' + esc(activeGuide.source || (activeGuide.usedGemini ? 'Gemini AI' : 'Blue Book Playbook')) + '</span>' +
              (activeGuide.verified
                ? '<span class="ars-mini-badge is-green">✓ Team Verified' + (activeGuide.verifiedBy ? (' · ' + esc(activeGuide.verifiedBy)) : '') + '</span>'
                : '<button type="button" class="btn btn-emerald btn-xs" data-action="ars-gemini-verify" data-jur-key="' + esc(jurKey) + '">✓ Verify &amp; Save Path for Team</button>') +
            '</div>' +
            '<ol class="ars-gemini-steps">' +
              activeGuide.steps.map(function (st) { return '<li>' + esc(st) + '</li>'; }).join('') +
            '</ol>' +
            (Array.isArray(activeGuide.searchTips) && activeGuide.searchTips.length
              ? '<div class="ars-gemini-tips"><strong>Troubleshooting Fallbacks:</strong><ul>' +
                  activeGuide.searchTips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') +
                '</ul></div>'
              : '') +
            (Array.isArray(activeGuide.caveats) && activeGuide.caveats.length
              ? '<div class="ars-gemini-caveats">' +
                  activeGuide.caveats.map(function (cv) { return '<div>⚠ ' + esc(cv) + '</div>'; }).join('') +
                '</div>'
              : '') +
          '</div>';
      } else {
        geminiStepsHtml =
          '<div class="muted" style="font-size:11.5px;">Click <strong>Ask Gemini: How to Schedule Here</strong> to get the exact numbered click-path, address-stripping rule, parcel fallback, and team-cached tips for <strong>' + esc(jur.city) + ', ' + esc(jur.state) + '</strong>.</div>';
      }

      var qrOutputUrl = arsUi.qrLastValue || job.decodedQrUrl || '';
      var isHttpQr = /^https?:\/\//i.test(qrOutputUrl);
      var jobWasContacted = isPreviouslyContacted(job);
      var atSyncStampTxt = atSyncMeta.isLive
        ? ('5s Live Sync' + (atSyncMeta.syncedClock ? (' · ' + atSyncMeta.syncedClock) : ''))
        : (atSyncMeta.loading ? 'Syncing Live Airtable…' : (atSyncMeta.error ? 'Airtable Sync Issue' : ('Seeded (' + atSyncMeta.cityCount + ' cities)')));

      var blueBookTabHtml =
        '<div class="ars-card ars-bluebook-card">' +
          '<div class="ars-section-head">' +
            '<div>' +
              '<strong>📘 Embedded Airtable Blue Book &amp; Contractor Notes</strong>' +
              '<span class="muted" style="font-size:11px; margin-left:6px;">' + esc(site.sourceGuideline) + '</span>' +
            '</div>' +
            '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
              (blueBook.vpnRequired ? '<span class="ars-mini-badge is-red">🔒 US VPN Required</span>' : '') +
              (blueBook.recordUrl ? '<a href="' + esc(blueBook.recordUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-xs">↗ Airtable Record</a>' : '') +
              '<span id="ws-fi-at-sync-stamp" class="ars-mini-badge ' + (atSyncMeta.isLive ? 'is-green' : (atSyncMeta.error ? 'is-amber' : 'is-indigo')) + ' tabular" title="' + esc(atSyncMeta.error || atSyncStampTxt) + '">' + esc(atSyncStampTxt) + '</span>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-at-sync"' + (atSyncMeta.loading ? ' disabled' : '') + ' title="Sync live Airtable Blue Book now">↻ Sync</button>' +
            '</div>' +
          '</div>' +

          // Automated Final Scheduling Portal Site Callout
          '<div class="ars-portal-callout">' +
            '<div class="ars-portal-callout-main">' +
              '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:3px;">' +
                '<span class="ars-portal-kicker">FINAL SCHEDULING PORTAL SITE</span>' +
                '<span class="ars-method-badge">' + esc(site.schedulingMethod) + '</span>' +
              '</div>' +
              '<div class="ars-portal-name">' + esc(site.siteName) + '</div>' +
              '<div class="ars-portal-url">' +
                (site.directScheduleUrl ? ('<code>' + esc(site.directScheduleUrl) + '</code>') : '<span class="muted">No direct URL in Blue Book — switch to Pre-Call Gate, QR &amp; Gemini tab</span>') +
                (site.fallbackContact ? (' <span class="muted">· Fallback: <strong>' + esc(site.fallbackContact) + '</strong></span>') : '') +
              '</div>' +
            '</div>' +
            '<div class="ars-portal-callout-act">' +
              (site.directScheduleUrl
                ? '<a href="' + esc(site.directScheduleUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">Launch Final Scheduling Portal ↗</a>'
                : '<button type="button" class="btn btn-secondary btn-sm" data-action="ars-center-tab" data-tab="tools">Open QR &amp; Gemini ✨</button>') +
            '</div>' +
          '</div>' +
          secondaryPortalHtml +

          // Live Airtable MUST DO & City Step / How to Schedule (matches Standard Final Inspection)
          (blueBook.mustDo ? '<div class="fi-cb-mustdo" style="margin-bottom:8px;"><strong>MUST DO:</strong> ' + esc(blueBook.mustDo) + '</div>' : '') +
          (blueBook.cityStep ? '<div class="fi-cb-substep" style="margin-bottom:6px;"><strong>City Step:</strong> ' + esc(blueBook.cityStep) + '</div>' : '') +
          (blueBook.howToSchedule ? '<div class="fi-cb-prose" style="margin-bottom:6px;"><strong>How to Schedule:</strong> ' + esc(blueBook.howToSchedule) + '</div>' : '') +

          // Jurisdiction Rules (2-Column Grid)
          '<div class="ars-bb-grid">' +
            '<div class="ars-bb-cell"><span class="ars-bb-lbl">Contractor Needed</span><strong>' + (blueBook.contractorRequired ? '⚠ YES — Contractor Tech On-Site' : 'No (Homeowner Access OK)') + '</strong></div>' +
            '<div class="ars-bb-cell"><span class="ars-bb-lbl">Advance Notice</span><strong>' + esc(blueBook.advanceNoticeLabel) + '</strong></div>' +
            '<div class="ars-bb-cell"><span class="ars-bb-lbl">Docs Required On-Site</span><strong>' + esc(blueBook.docsRequired) + '</strong></div>' +
            '<div class="ars-bb-cell"><span class="ars-bb-lbl">Correction Photos Allowed</span><strong>' + (blueBook.correctionPhotosAccepted ? 'Yes' : 'No (Physical Final Required)') + '</strong></div>' +
            (blueBook.ogRequired ? '<div class="ars-bb-cell"><span class="ars-bb-lbl">OG Permit / Plans</span><strong>' + esc(blueBook.ogRequired) + '</strong></div>' : '') +
            (blueBook.bsOffice ? '<div class="ars-bb-cell"><span class="ars-bb-lbl">B&amp;S Main Office</span><strong>' + esc(blueBook.bsOffice) + '</strong></div>' : '') +
            (blueBook.timeframeInstructions ? '<div class="ars-bb-cell is-full"><span class="ars-bb-lbl">Timeframe</span><div style="white-space:pre-wrap; font-size:11.5px;">' + esc(blueBook.timeframeInstructions) + '</div></div>' : '') +
            (blueBook.specialRule
              ? '<div class="ars-bb-cell is-full"><span class="ars-bb-lbl">Special Jurisdiction Rule / Notes</span><div style="white-space:pre-wrap;">' + esc(blueBook.specialRule) + '</div></div>'
              : '') +
          '</div>' +

          // Portal & Runner Login Box + Contractor Notes
          '<div class="ars-runner-strip' + (runnerMismatch ? ' is-mismatch' : '') + '">' +
            '<div class="ars-runner-item"><span class="ars-bb-lbl">Permit Runner</span><strong class="tabular">' + esc(blueBook.runnerOnPermit) + '</strong></div>' +
            '<div class="ars-runner-item"><span class="ars-bb-lbl">Airtable Login</span><strong class="tabular">' + esc(blueBook.airtableLogin) + '</strong>' + (runnerMismatch ? ' <span class="ars-mini-badge is-amber">⚠ Login Mismatch</span>' : '') + '</div>' +
            '<div class="ars-runner-item"><span class="ars-bb-lbl">Auth / Access Code</span>' +
              (job.authCode
                ? '<button type="button" class="btn btn-secondary btn-xs tabular" data-action="ws-fi-ob-copy" data-copy-val="' + esc(job.authCode) + '">' + esc(job.authCode) + ' ⧉</button>'
                : '<span class="muted">None</span>') +
            '</div>' +
            '<div class="ars-runner-item"><span class="ars-bb-lbl">Ladder Policy</span><span class="ars-mini-badge ' + (blueBook.ladderProvidedByContractor ? 'is-amber' : 'is-green') + '">' + (blueBook.ladderProvidedByContractor ? 'Contractor Provides' : 'Homeowner Provides / None') + '</span></div>' +
            '<div class="ars-runner-item"><span class="ars-bb-lbl">Callback #</span><button type="button" class="btn-ghost btn-xs tabular" data-action="ws-fi-ob-copy" data-copy-val="855-742-8171"><strong>855-742-8171</strong> ⧉</button></div>' +
          '</div>' +

          // Matched Live Airtable Portal Logins & Inspectors (matches Standard Final Inspection)
          (((blueBook.matchingLogins && blueBook.matchingLogins.length) || (blueBook.matchingInspectors && blueBook.matchingInspectors.length))
            ? '<div class="fi-login-row" style="margin-top:8px;">' +
                (blueBook.matchingLogins || []).map(function (lg) {
                  return '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; font-size:12px;">' +
                    '<span>🔑 <strong>' + esc(lg.city) + '</strong>' + (lg.contractor ? ' (' + esc(lg.contractor) + ')' : '') + '</span>' +
                    '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
                      (lg.recordUrl ? '<a href="' + esc(lg.recordUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-xs">↗ Airtable</a>' : '') +
                      (lg.link ? '<a href="' + esc(lg.link) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs">↗ Portal</a>' : '') +
                      (lg.username ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-at-copy" data-copy-label="Username" data-copy-val="' + esc(lg.username) + '">Copy User</button>' : '') +
                      (lg.password ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-at-copy" data-copy-label="Password" data-copy-val="' + esc(lg.password) + '">Copy Pass</button>' : '') +
                    '</div>' +
                  '</div>';
                }).join('') +
                (blueBook.matchingInspectors || []).map(function (ins) {
                  return '<div style="font-size:12px; color:var(--text-secondary);">👷 Inspector: <strong>' + esc(ins.name) + '</strong>' +
                    (ins.phone ? (' · <code>' + esc(ins.phone) + '</code>') : '') +
                    (ins.email ? (' · ' + esc(ins.email)) : '') +
                  '</div>';
                }).join('') +
              '</div>'
            : '') +

          // Scraped IPP Metadata & Last Note (when present from IPP batch import / seed)
          ((job.permitStatus || job.hersStatus || job.permitExpiredDate || Number(job.fails || 0) > 0 || job.mailingStatus || job.inspAssignee || job.lastNote)
            ? '<div class="ars-bb-grid" style="margin-top:8px;">' +
                (job.permitStatus ? '<div class="ars-bb-cell"><span class="ars-bb-lbl">Permit Status</span><strong>' + esc(job.permitStatus) + (job.cityType ? (' · ' + esc(job.cityType)) : '') + '</strong></div>' : '') +
                (job.hersStatus ? '<div class="ars-bb-cell"><span class="ars-bb-lbl">HERS / CF3R Status</span><strong>' + esc(job.hersStatus) + '</strong></div>' : '') +
                (job.permitExpiredDate ? '<div class="ars-bb-cell"><span class="ars-bb-lbl">Permit Expiration</span><strong class="tabular">' + esc(job.permitExpiredDate) + '</strong></div>' : '') +
                ((Number(job.fails || 0) > 0 || job.mailingStatus) ? '<div class="ars-bb-cell"><span class="ars-bb-lbl">Fails / Mailing</span><strong>' + Number(job.fails || 0) + ' fail(s)' + (job.mailingStatus ? (' · ' + esc(job.mailingStatus)) : '') + '</strong></div>' : '') +
                (job.lastNote
                  ? '<div class="ars-bb-cell is-full"><span class="ars-bb-lbl">Last IPP Note' + (job.lastNoteDate ? (' (' + esc(job.lastNoteDate) + ')') : '') + '</span><div style="white-space:pre-wrap; font-size:11.5px; line-height:1.45;">' + esc(job.lastNote) + '</div></div>'
                  : '') +
              '</div>'
            : '') +
        '</div>';

      var gateToolsTabHtml =
        // 1. PRE-CALL VERIFICATION GATE
        '<div class="ars-card ars-gate-card' + (gateReadyToCall ? ' is-ready' : '') + '">' +
          '<div class="ars-section-head">' +
            '<strong>🚦 Pre-Call Verification Gate</strong>' +
            '<span class="ars-mini-badge ' + (gateReadyToCall ? 'is-green' : 'is-amber') + '">' + (gateReadyToCall ? '✓ Ready to Dial Homeowner' : 'Check Portal Dates Before Calling') + '</span>' +
          '</div>' +
          '<div class="ars-gate-checks">' +
            '<label class="ars-gate-item' + (arsUi.gateBlueBook ? ' is-done' : '') + '">' +
              '<input type="checkbox" data-ars-gate="bluebook"' + (arsUi.gateBlueBook ? ' checked' : '') + ' />' +
              '<span>1. Blue Book &amp; Contractor Notes Checked</span>' +
            '</label>' +
            '<label class="ars-gate-item' + (arsUi.gatePortalChecked ? ' is-done' : '') + '">' +
              '<input type="checkbox" data-ars-gate="portal"' + (arsUi.gatePortalChecked ? ' checked' : '') + ' />' +
              '<span>2. Final Scheduling Portal Logged In &amp; Dates Verified</span>' +
            '</label>' +
            '<label class="ars-gate-item' + (arsUi.gateLadderChecked ? ' is-done' : '') + '">' +
              '<input type="checkbox" data-ars-gate="ladder"' + (arsUi.gateLadderChecked ? ' checked' : '') + ' />' +
              '<span>3. Ladder / Access Policy Confirmed</span>' +
            '</label>' +
          '</div>' +
        '</div>' +

        // 2. BUILT-IN DIRECT QR CODE DECODER (QR-TO-LINK)
        '<div class="ars-card ars-qr-card" id="ars-qr-dropzone">' +
          '<div class="ars-section-head">' +
            '<div>' +
              '<strong>📷 Direct QR Code Decoder (QR-to-Link)</strong>' +
              '<span class="muted" style="font-size:11px; margin-left:6px;">No phone or Messenger needed — press Ctrl+V anywhere or drop QR snip</span>' +
            '</div>' +
            '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
              '<label class="btn btn-secondary btn-xs" style="cursor:pointer; margin:0;">Upload QR Image<input id="ars-qr-file-input" type="file" accept="image/*" hidden /></label>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ars-qr-webcam">🎥 Scan Webcam</button>' +
            '</div>' +
          '</div>' +
          '<div class="ars-qr-zone">' +
            '<div class="ars-qr-hint">' +
              (arsUi.qrDecoding
                ? '🔍 Decoding QR code locally…'
                : 'Snip a permit QR code (<code>Win+Shift+S</code>) and press <strong>Ctrl+V</strong>, or drag-and-drop PNG/JPG here.') +
            '</div>' +
            (arsUi.qrStatusMsg ? '<div class="ars-qr-status">' + esc(arsUi.qrStatusMsg) + '</div>' : '') +
            (qrOutputUrl
              ? '<div class="ars-qr-result">' +
                  '<div class="ars-qr-url tabular">' + esc(qrOutputUrl) + (arsUi.qrEngine ? (' <span class="muted">(' + esc(arsUi.qrEngine) + ')</span>') : '') + '</div>' +
                  '<div class="ars-qr-actions">' +
                    (isHttpQr ? '<a href="' + esc(qrOutputUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">Open Link in New Tab ↗</a>' : '') +
                    '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ob-copy" data-copy-val="' + esc(qrOutputUrl) + '">Copy URL</button>' +
                    '<button type="button" class="btn btn-emerald btn-xs" data-action="ars-qr-save">Save to Job</button>' +
                  '</div>' +
                '</div>'
              : '') +
          '</div>' +
        '</div>' +

        // 3. GEMINI PORTAL NAVIGATION ASSISTANT (WHERE TO SCHEDULE)
        '<div class="ars-card ars-gemini-card">' +
          '<div class="ars-section-head">' +
            '<div>' +
              '<strong>✨ Gemini Portal Navigation Assistant</strong>' +
              '<span class="muted" style="font-size:11px; margin-left:6px;">Where to Schedule · Step-by-Step Click Path</span>' +
            '</div>' +
            '<button type="button" class="btn btn-primary btn-xs" data-action="ars-ask-gemini"' + (arsUi.geminiLoading ? ' disabled' : '') + '>' + (arsUi.geminiLoading ? 'Asking Gemini…' : '✨ Ask Gemini: How to Schedule Here') + '</button>' +
          '</div>' +
          geminiStepsHtml +
        '</div>';

      centerPaneHtml =
        '<section class="ars-center-pane" data-ars-active-job-id="' + esc(job.id) + '">' +
          // 1. Job Header & Auto-Detected Jurisdiction Strip
          '<div class="ars-card ars-job-header">' +
            '<div class="ars-job-head-top">' +
              '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                '<span class="ars-job-id tabular">Job #' + esc(job.jobNumber) + '</span>' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ob-copy" data-copy-val="' + esc(job.jobNumber) + '">Copy #</button>' +
                '<span class="ars-permits-pill">' + permitsArr.length + ' Permit' + (permitsArr.length === 1 ? '' : 's') + ': ' + esc(permitsArr.join(' + ')) + '</span>' +
                (job.permitNumber ? '<button type="button" class="btn btn-secondary btn-xs tabular" data-action="ws-fi-ob-copy" data-copy-val="' + esc(job.permitNumber) + '">Permit #' + esc(job.permitNumber) + ' ⧉</button>' : '') +
              '</div>' +
              '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
                ((isPreviouslyContacted(job) || Number(job.numberOfCalls || 0) > 0)
                  ? ((Solari.Store && Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp())
                      ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-ledger-edit" data-ledger-type="ars-outbound" data-record-id="' + esc(job.id) + '">✎ Edit Record</button>'
                      : '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-ledger-request-edit" data-ledger-type="ars-outbound" data-record-id="' + esc(job.id) + '">📝 Request Correction</button>')
                  : '') +
                '<a href="https://ipermitpro.com" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">Open in IPP ↗</a>' +
                '<a href="https://airtable.com/app2IR5bEsg3r9FHh" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs">Airtable ↗</a>' +
              '</div>' +
            '</div>' +
            '<div class="ars-job-meta-row">' +
              '<div><span class="muted">Homeowner:</span> <strong>' + esc(job.homeowner || '—') + '</strong></div>' +
              '<div><span class="muted">Contractor:</span> <strong>' + esc(job.company || 'ARS') + '</strong></div>' +
              '<div><span class="muted">Job Type:</span> <strong>' + esc(job.jobType || '—') + '</strong></div>' +
            '</div>' +
            '<div class="ars-addr-row">' +
              '<span><span class="muted">Address:</span> <strong>' + esc(job.streetAddress || '—') + '</strong></span>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ob-copy" data-copy-val="' + esc(job.streetAddress || '') + '">Copy Address</button>' +
            '</div>' +

            // Automated City/County Jurisdiction Strip
            '<div class="ars-jur-strip">' +
              '<div class="ars-jur-left">' +
                '<span class="ars-jur-tag">📍 Auto-Detected Jurisdiction</span>' +
                '<strong>' + esc(jur.city) + ', ' + esc(jur.state) + '</strong>' +
                '<span class="muted">·</span>' +
                '<span>' + esc(jur.county) + '</span>' +
                '<span class="ars-mini-badge is-blue">' + esc(jur.jurisdictionType) + '</span>' +
                '<span class="ars-mini-badge is-green">' + esc(jur.confidence) + '</span>' +
                '<span class="muted" style="font-size:11px;">Blue Book Key: <code>' + esc(jur.airtableLookupKey) + '</code></span>' +
              '</div>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ars-toggle-jur-override">Override ▾</button>' +
            '</div>' +
            (arsUi.jurOverrideOpen
              ? '<div class="ars-jur-override-box">' +
                  '<label style="font-size:11px; font-weight:700;">Override Border Jurisdiction / Airtable Key:</label>' +
                  '<select id="ars-jur-override-sel" class="select" style="max-width:280px; padding:4px 8px; font-size:12px;">' +
                    '<option value="">Auto-Detect from Address</option>' +
                    Object.keys(Solari.ArsOutbound.CURATED_SCHEDULING_PORTALS).map(function (k) {
                      var label = k.replace(/\b\w/g, function (ch) { return ch.toUpperCase(); });
                      return '<option value="' + esc(k) + '"' + (jurKey === k ? ' selected' : '') + '>' + esc(label) + '</option>';
                    }).join('') +
                  '</select>' +
                  '<button type="button" class="btn btn-primary btn-xs" data-action="ars-apply-jur-override">Apply</button>' +
                '</div>'
              : '') +

            // Previously Contacted Alert Banner
            (jobWasContacted
              ? '<div class="ars-alert-banner is-completed">' +
                  '<strong>✓ Previously Contacted Contact:</strong> ' +
                  'Status <strong>' + esc(job.lastDisposition || job.queueStatus || 'Completed') + '</strong>' +
                  ' (Calls: <strong class="tabular">' + Number(job.numberOfCalls || 0) + '</strong>)' +
                  (job.completedByName ? (' · by <strong>' + esc(job.completedByName) + '</strong>') : '') +
                  (job.completedAt ? (' on <span class="tabular">' + esc(formatShortStamp(job.completedAt)) + '</span>') : '') +
                  (job.callNote ? (' — <span class="muted">"' + esc(String(job.callNote).slice(0, 140)) + '"</span>') : '') +
                '</div>'
              : '') +

            // Conditional Alert Banners (Duplicate Account / Portal Outage)
            ((job.isDuplicateAccount || job.duplicateOf || job.priorFailedAccountId)
              ? '<div class="ars-alert-banner is-danger">' +
                  '<strong>⚠ Duplicate / Prior Failed Inspection Account Detected:</strong> Prior account <code class="tabular">#' + esc(job.priorFailedAccountId || job.duplicateOf) + '</code> vs. active account <code class="tabular">#' + esc(job.jobNumber) + '</code> — verify prior failed notes before scheduling.' +
                '</div>'
              : '') +
            (blueBook.portalOutageNotice
              ? '<div class="ars-alert-banner is-warn">' +
                  '<strong>🚨 Portal Outage / Transition Notice:</strong> ' + esc(blueBook.portalOutageNotice) +
                '</div>'
              : '') +
          '</div>' +

          // 2. Center Pane Mode Tabs (Eliminates vertical scroll between Blue Book & Pre-Call Gate / QR / Gemini)
          '<div class="ars-center-tabs" role="tablist">' +
            '<button type="button" role="tab" aria-selected="' + (arsUi.centerTab === 'bluebook' ? 'true' : 'false') + '" class="ars-ctab' + (arsUi.centerTab === 'bluebook' ? ' active' : '') + '" data-action="ars-center-tab" data-tab="bluebook">' +
              '📘 Embedded Airtable Blue Book &amp; Notes' +
              '<span class="ars-mini-badge ' + (atSyncMeta.isLive ? 'is-green' : 'is-indigo') + '">' + (atSyncMeta.isLive ? 'Live' : 'Blue Book') + '</span>' +
            '</button>' +
            '<button type="button" role="tab" aria-selected="' + (arsUi.centerTab === 'tools' ? 'true' : 'false') + '" class="ars-ctab' + (arsUi.centerTab === 'tools' ? ' active' : '') + '" data-action="ars-center-tab" data-tab="tools">' +
              '🚦 Pre-Call Gate, QR &amp; Gemini' +
              '<span class="ars-mini-badge ' + (gateReadyToCall ? 'is-green' : 'is-amber') + '">' + (gateReadyToCall ? 'Ready ✓' : 'Verify Portal') + '</span>' +
              (job.hasQrPermit ? '<span class="ars-mini-badge is-indigo">QR</span>' : '') +
              (activeGuide && activeGuide.verified ? '<span class="ars-mini-badge is-green">✨ Verified</span>' : '') +
            '</button>' +
          '</div>' +

          (arsUi.centerTab === 'tools' ? gateToolsTabHtml : blueBookTabHtml) +
        '</section>';
    }

    // =========================================================================
    // RIGHT PANE — OUTREACH SCRIPT, LIVE CHECKLIST & 1-CLICK DISPOSITIONS (360px)
    // =========================================================================
    var rightPaneHtml = '';
    if (!job) {
      rightPaneHtml = '<aside class="ars-right-pane"><div class="empty-state" style="padding:36px 12px;">No active job selected.</div></aside>';
    } else {
      var agentName = (emp && emp.name) || 'Solari Specialist';
      var vmScript = Solari.ArsOutbound.buildVoicemailScript(agentName, job.company, job);
      var liveNote = buildCurrentIpNote(job);
      var readyRingCls = arsUi.gatePortalChecked ? ' is-ready-to-call' : '';
      var dispButtons = [
        { lbl: 'Scheduled', cls: 'ars-disp-green' },
        { lbl: 'Voicemail Left', cls: 'ars-disp-blue' },
        { lbl: 'No Voicemail Setup', cls: 'ars-disp-slate' },
        { lbl: 'Busy / Dropped', cls: 'ars-disp-amber' },
        { lbl: 'Tenant Referral', cls: 'ars-disp-indigo' },
        { lbl: 'Portal Blocked', cls: 'ars-disp-red' },
        { lbl: 'Mail Certified Letter', cls: 'ars-disp-amber' },
        { lbl: 'Scheduled by Other', cls: 'ars-disp-purple' }
      ].map(function (d) {
        return '<button type="button" class="ars-disp-btn ' + d.cls + (arsUi.selectedDisp === d.lbl ? ' is-selected' : '') + '" data-action="ars-pick-disp" data-disp="' + esc(d.lbl) + '">' + esc(d.lbl) + '</button>';
      }).join('');

      var outreachBodyHtml = arsUi.outreachTab === 'script'
        ? '<div class="ars-script-box">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">' +
              '<strong style="font-size:11.5px;">Standardized Voicemail Script</strong>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ob-copy" data-copy-val="' + esc(vmScript) + '">Copy Script</button>' +
            '</div>' +
            '<div class="ars-script-text">' + esc(vmScript) + '</div>' +
            '<div class="muted" style="font-size:10.5px; margin-top:6px;">Always state callback <strong>855-742-8171</strong> clearly twice and never mention internal mailing estimates.</div>' +
          '</div>'
        : '<div class="ars-checklist">' +
            '<label class="ars-chk-row"><input type="checkbox" data-ars-chk="identity"' + (arsUi.chkIdentity ? ' checked' : '') + ' /><span>1. Confirm Identity &amp; Equipment Installed</span></label>' +
            '<label class="ars-chk-row"><input type="checkbox" data-ars-chk="tenant"' + (arsUi.chkTenant ? ' checked' : '') + ' /><span>2. Tenant / Rental Property Check</span></label>' +
            (arsUi.chkTenant
              ? '<div class="ars-tenant-inline">' +
                  '<input id="ars-tenant-name" class="input" type="text" placeholder="Tenant Name (e.g., Mr. Diaz)" value="' + esc(arsUi.tenantName) + '" />' +
                  '<input id="ars-tenant-phone" class="input tabular" type="tel" placeholder="Tenant Phone" value="' + esc(arsUi.tenantPhone) + '" />' +
                '</div>'
              : '') +
            '<label class="ars-chk-row"><input type="checkbox" data-ars-chk="portalDate"' + (arsUi.chkPortalDate ? ' checked' : '') + ' /><span>3. Confirmed Portal Date</span></label>' +
            '<input id="ars-sched-date" class="input tabular" type="date" value="' + esc(arsUi.scheduledDate) + '" style="margin:-2px 0 4px 22px; width:calc(100% - 22px); padding:4px 8px; font-size:12px;" />' +
            '<label class="ars-chk-row"><input type="checkbox" data-ars-chk="ladder"' + (arsUi.chkLadder ? ' checked' : '') + ' /><span>4. Ladder / Equipment Access Confirmed</span></label>' +
            '<label class="ars-chk-row"><input type="checkbox" data-ars-chk="gateCode"' + (arsUi.chkGateCode ? ' checked' : '') + ' /><span>5. Gate Code / Pets / Access Notes</span></label>' +
            '<input id="ars-gate-code" class="input" type="text" placeholder="Gate code or access note (optional)" value="' + esc(arsUi.gateCode) + '" style="margin:-2px 0 4px 22px; width:calc(100% - 22px); padding:4px 8px; font-size:12px;" />' +
            '<label class="ars-chk-row"><input type="checkbox" data-ars-chk="wholeDay"' + (arsUi.chkWholeDay ? ' checked' : '') + ' /><span>6. 9:00 AM – 3:00 PM Whole-Day Window Set</span></label>' +
            '<label class="ars-chk-row"><input type="checkbox" data-ars-chk="confirmChannel"' + (arsUi.chkConfirmChannel ? ' checked' : '') + ' /><span>7. SMS / Email Confirmation + Verified Email</span></label>' +
            '<div style="display:flex; gap:6px; margin:-2px 0 4px 22px;">' +
              '<select id="ars-confirm-chan" class="select" style="width:92px; padding:4px 6px; font-size:11.5px;">' +
                '<option value="SMS"' + (arsUi.confirmChannel === 'SMS' ? ' selected' : '') + '>SMS</option>' +
                '<option value="Email"' + (arsUi.confirmChannel === 'Email' ? ' selected' : '') + '>Email</option>' +
              '</select>' +
              '<input id="ars-verified-email" class="input" type="email" placeholder="Verified H/O email" value="' + esc(arsUi.verifiedEmail) + '" style="flex:1; padding:4px 8px; font-size:11.5px;" />' +
            '</div>' +
            '<label class="ars-chk-row"><input type="checkbox" data-ars-chk="printedPermits"' + (arsUi.chkPrintedPermits ? ' checked' : '') + ' /><span>8. Printed Permits On-Site Confirmed</span></label>' +
            '<label class="ars-chk-row" style="margin-left:20px; font-size:11.5px;"><input type="checkbox" data-ars-chk="queuePermitEmail"' + (arsUi.queuePermitEmail ? ' checked' : '') + ' /><span>Queue Permit PDF Email to Homeowner</span></label>' +
          '</div>';

      rightPaneHtml =
        '<aside class="ars-right-pane' + readyRingCls + '">' +
          // 1. RingCentral Outreach Header
          '<div class="ars-rc-header">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">' +
              '<strong style="font-size:12.5px;">📞 RingCentral Outreach</strong>' +
              (arsUi.gatePortalChecked
                ? '<span class="ars-mini-badge is-green">Ready to Call</span>'
                : '<span class="ars-mini-badge is-amber">Verify Portal First</span>') +
            '</div>' +
            '<div class="ars-phone-row">' +
              '<a href="tel:' + esc(String(job.phone || '').replace(/[^\d+]/g, '')) + '" class="ars-phone-link tabular" data-action="ars-rc-ping">' + esc(job.phone || '(No Phone — Check IPP)') + '</a>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ob-copy" data-copy-val="' + esc(job.phone || '') + '">Copy</button>' +
              '<button type="button" class="btn ' + (arsUi.doubleDialCount >= 2 ? 'btn-emerald' : 'btn-secondary') + ' btn-xs tabular" data-action="ars-double-dial" title="Log Double-Dial attempt">Dial ' + (arsUi.doubleDialCount === 0 ? '1' : (arsUi.doubleDialCount === 1 ? '1 ✓ · Dial 2' : '2 ✓')) + '</button>' +
            '</div>' +
            (arsUi.tenantPhone
              ? '<div class="ars-alt-phone">Tenant: <strong>' + esc(arsUi.tenantName || 'Tenant') + '</strong> · <a href="tel:' + esc(arsUi.tenantPhone.replace(/[^\d+]/g, '')) + '" class="tabular">' + esc(arsUi.tenantPhone) + '</a></div>'
              : '') +
          '</div>' +

          // 2. Tabbed Script & 8-Point Checklist
          '<div class="ars-outreach-tabs">' +
            '<button type="button" class="ars-otab' + (arsUi.outreachTab === 'script' ? ' active' : '') + '" data-action="ars-outreach-tab" data-tab="script">Voicemail Script</button>' +
            '<button type="button" class="ars-otab' + (arsUi.outreachTab === 'checklist' ? ' active' : '') + '" data-action="ars-outreach-tab" data-tab="checklist">Live Call Checklist (8)</button>' +
          '</div>' +
          '<div class="ars-outreach-body">' +
            outreachBodyHtml +
          '</div>' +

          // 3. 1-Click Disposition Buttons + Auto-Generated IP Notation
          '<div class="ars-disp-footer">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:2px;">' +
              '<strong style="font-size:11.5px;">Select Disposition</strong>' +
              '<label style="font-size:11px; display:inline-flex; align-items:center; gap:4px; cursor:pointer;"><input type="checkbox" data-ars-chk="textlineSent"' + (arsUi.textlineSent ? ' checked' : '') + ' /><span>Textline SMS Sent</span></label>' +
            '</div>' +
            '<div class="muted" style="font-size:10.5px; margin-bottom:5px;">Click Complete below to log &amp; remove from queue</div>' +
            '<div class="ars-disp-grid">' + dispButtons + '</div>' +
            '<input id="ars-custom-note" class="input" type="text" placeholder="Optional extra call detail..." value="' + esc(arsUi.customNote) + '" style="margin-top:6px; padding:5px 8px; font-size:11.5px;" />' +
            '<div class="ars-ip-note-wrap">' +
              '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:3px;">' +
                '<span class="ars-bb-lbl">Auto-Generated IPP Notation</span>' +
                '<button type="button" class="btn-ghost btn-xs" data-action="ws-fi-ob-copy" data-copy-val="' + esc(liveNote) + '">Copy Note for IPP</button>' +
              '</div>' +
              '<textarea id="ars-ip-note-box" class="ars-ip-note-area" rows="3" readonly>' + esc(liveNote) + '</textarea>' +
            '</div>' +
            '<button type="button" class="btn btn-primary" style="width:100%; margin-top:6px; font-weight:700;" data-action="ars-complete-next">✓ Complete (' + esc(arsUi.selectedDisp) + ') &amp; Next Job &rarr;</button>' +
          '</div>' +
        '</aside>';
    }

    return '<div class="ars-flight-shell" id="ars-outbound-root">' +
      topBarHtml +
      '<div class="ars-3pane">' +
        leftPaneHtml +
        centerPaneHtml +
        rightPaneHtml +
      '</div>' +
    '</div>';
  }

  function renderBatchImportModalHtml() {
    var preview = arsUi.batchPreview;
    var warnHtml = '';
    if (preview && preview.warnings && preview.warnings.length) {
      warnHtml =
        '<div class="ars-alert-banner is-warn" style="margin-top:8px;">' +
          '<strong>⚠ Auto-Exclusion Guardrail Flagged ' + preview.warnings.length + ' Row(s):</strong>' +
          '<ul style="margin:4px 0 0 16px; padding:0; font-size:11.5px;">' +
            preview.warnings.slice(0, 8).map(function (w) {
              return '<li>Row ' + w.rowIndex + ' (Job #' + esc(w.jobNumber) + ' · ' + esc(w.homeowner) + '): <strong>' + esc(w.reason) + '</strong></li>';
            }).join('') +
          '</ul>' +
        '</div>';
    }
    var mappingHtml = '';
    var sampleTableHtml = '';
    if (preview && preview.rows && preview.rows.length) {
      var mc = preview.mappedColumns || {};
      var keyPairs = [
        ['jobNumber', 'Job #'],
        ['homeowner', 'Homeowner'],
        ['streetAddress', 'Address'],
        ['assignedCity', 'City'],
        ['company', 'Company'],
        ['permitNumber', 'Permit #'],
        ['numberOfCalls', 'Calls'],
        ['permitAssignee', 'Runner'],
        ['duplicateOf', 'Dup Of'],
        ['lastNote', 'Last Note']
      ];
      var mappedPills = keyPairs.map(function (pair) {
        var matched = mc[pair[0]];
        return matched
          ? '<span class="ars-mini-badge is-green">✓ ' + esc(pair[1]) + ' ← ' + esc(matched) + '</span>'
          : (pair[0] === 'homeowner' ? '<span class="ars-mini-badge is-amber">⚠ Homeowner column not detected</span>' : '');
      }).filter(Boolean).join(' ');
      var missingHoCount = preview.rows.filter(function (r) { return !String(r.homeowner || '').trim(); }).length;
      mappingHtml =
        '<div style="padding:8px 10px; border:1px solid var(--border); border-radius:8px; background:var(--surface-subtle); font-size:11px;">' +
          '<div style="margin-bottom:5px;"><strong>Detected Header Row:</strong> ' + (preview.headerRowIndex >= 0 ? ('Row ' + (preview.headerRowIndex + 1)) : 'Positional fallback (no header found)') +
            (missingHoCount > 0 ? (' · <span style="color:var(--amber); font-weight:700;">' + missingHoCount + ' row(s) missing Homeowner</span>') : ' · <span style="color:var(--emerald); font-weight:700;">All Homeowner names scraped ✓</span>') +
          '</div>' +
          '<div style="display:flex; flex-wrap:wrap; gap:4px;">' + mappedPills + '</div>' +
        '</div>';

      var sampleRows = preview.rows.slice(0, 5).map(function (r) {
        var flags = [];
        if (r.exclusionReason) flags.push('<span class="ars-mini-badge is-amber">Excl</span>');
        if (r.isDuplicateAccount) flags.push('<span class="ars-mini-badge is-red">Dup #' + esc(r.duplicateOf) + '</span>');
        if (r.hasQrPermit) flags.push('<span class="ars-mini-badge is-indigo">QR</span>');
        if (r.permitAssignee) flags.push('<span class="ars-mini-badge is-blue">' + esc(r.permitAssignee.split(' ')[0]) + '</span>');
        return '<tr>' +
          '<td class="tabular"><strong>#' + esc(r.jobNumber) + '</strong></td>' +
          '<td>' + (r.homeowner ? ('<strong>' + esc(r.homeowner) + '</strong>') : '<span style="color:var(--amber);">—</span>') + '</td>' +
          '<td>' + esc(r.assignedCity || '—') + ', ' + esc(r.state || '') + '</td>' +
          '<td>' + esc(String(r.company || '').slice(0, 24)) + '</td>' +
          '<td class="tabular">' + esc(r.permitNumber || '—') + '</td>' +
          '<td class="tabular">' + Number(r.numberOfCalls || 0) + '</td>' +
          '<td>' + (flags.join(' ') || '<span class="muted">OK</span>') + '</td>' +
        '</tr>';
      }).join('');
      sampleTableHtml =
        '<div class="table-wrap" style="max-height:190px; overflow:auto; border:1px solid var(--border); border-radius:8px;">' +
          '<table style="font-size:11px; margin:0;">' +
            '<thead><tr><th>Job #</th><th>Homeowner</th><th>City / ST</th><th>Company</th><th>Permit #</th><th>Calls</th><th>Flags</th></tr></thead>' +
            '<tbody>' + sampleRows + '</tbody>' +
          '</table>' +
        '</div>';
    }

    var summaryHtml = preview
      ? '<div class="ars-alert-banner is-completed" style="margin-top:4px;">' +
          '<strong>✓ Ready to Import' + (preview.sourceName ? (' (' + esc(preview.sourceName) + ')') : '') + ':</strong> ' +
          'Parsed <strong>' + preview.rows.length + '</strong> row(s) — <strong>' + (preview.rows.length - preview.excludedCount) + '</strong> eligible for ARS Outbound (sorted 0-Call priority first, auto-resolved City/County &amp; Final Scheduling Portal).' +
        '</div>'
      : '';

    return '<div style="display:flex; flex-direction:column; gap:10px;">' +
      '<div class="ars-import-upload-box">' +
        '<div>' +
          '<strong style="font-size:13px;">📂 Supervisor Upload — Excel (.xlsx / .xls) or CSV from iPermit Pro Portal (IPP)</strong>' +
          '<div class="muted" style="font-size:11.5px; margin-top:2px;">Auto-detects header row &amp; scrapes Homeowner, Address/ZIP, Duplicate Account #, Permit #, Auth Code, Runner/Assignee, HERS, Ladder Requirement, Phone/Email &amp; Last Note.</div>' +
        '</div>' +
        '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:8px;">' +
          '<label class="btn btn-primary btn-sm" style="cursor:pointer; margin:0;">📄 Choose .xlsx or .csv File<input id="ars-batch-file-input" type="file" accept=".xlsx,.xls,.csv,.tsv,.txt" hidden /></label>' +
          (arsUi.batchFileName ? '<span class="ars-mini-badge is-green">Loaded: ' + esc(arsUi.batchFileName) + '</span>' : '<span class="muted" style="font-size:11.5px;">No file selected yet</span>') +
        '</div>' +
      '</div>' +
      '<details' + (!arsUi.batchFileName ? ' open' : '') + '>' +
        '<summary style="font-size:12px; font-weight:700; cursor:pointer; color:var(--text-secondary);">Or Paste Tab-Separated / CSV Rows from IPP</summary>' +
        '<textarea id="ars-batch-textarea" class="input" rows="5" style="font-family:monospace; font-size:11.5px; margin-top:6px;" placeholder="Job #\tAddress\tState\tDate\tCompany\tJob Type\tHomeowner\tCalls\tTags&#10;2282001\t4728 NE Shore Dr, Lake Forest Park\tWA\t12/24/2026\tARS - Blue Flame\tFurnace Final\tJane Doe\t0\tCALL H/O">' + esc(arsUi.batchPasteText) + '</textarea>' +
      '</details>' +
      '<div style="display:flex; gap:12px; align-items:center; flex-wrap:wrap;">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-action="ars-batch-preview">🔍 Preview &amp; Check Mapping</button>' +
        '<label style="font-size:12px; display:inline-flex; align-items:center; gap:5px; cursor:pointer;"><input id="ars-batch-update-existing" type="checkbox" checked /><span>Update existing queued jobs with newly scraped details</span></label>' +
        '<label style="font-size:12px; display:inline-flex; align-items:center; gap:5px; cursor:pointer;"><input id="ars-batch-include-excluded" type="checkbox" /><span>Include Nevada / Riverside rows</span></label>' +
      '</div>' +
      summaryHtml +
      mappingHtml +
      sampleTableHtml +
      warnHtml +
      '<div style="display:flex; justify-content:flex-end; gap:8px; padding-top:8px; border-top:1px solid var(--border);">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-action="ars-batch-confirm">📥 Import into ARS Outbound Queue</button>' +
      '</div>' +
    '</div>';
  }

  Solari.Views.ArsOutbound = {
    render: renderArsFlightDeck,
    renderBatchImportModalHtml: renderBatchImportModalHtml,
    getState: function () { return arsUi; },
    setFilter: function (f, state) {
      arsUi.filter = (f === 'worked' || f === 'scheduled' || !f) ? '0calls' : f;
      if (state) {
        var nextFiltered = getFilteredArsJobs(state);
        var curStillIn = nextFiltered.some(function (j) { return j && j.id === arsUi.activeJobId; });
        if (!curStillIn) {
          var pick = nextFiltered[0] || null;
          arsUi.activeJobId = pick ? pick.id : '';
          resetJobFormState(pick);
        }
      }
    },
    setCenterTab: function (tab) { arsUi.centerTab = tab === 'tools' ? 'tools' : 'bluebook'; },
    setSearch: function (q) { arsUi.search = String(q || ''); },
    toggleQueue: function () { arsUi.queueCollapsed = !arsUi.queueCollapsed; },
    selectJob: function (jobId, state) {
      arsUi.activeJobId = jobId || '';
      var all = (state && Array.isArray(state.fiOutboundQueue)) ? state.fiOutboundQueue : [];
      var job = all.find(function (j) { return j && j.id === jobId; }) || null;
      resetJobFormState(job);
      return job;
    },
    getActiveJobObj: function (state) {
      return getActiveJob(state, getFilteredArsJobs(state));
    },
    setOutreachTab: function (tab) { arsUi.outreachTab = tab === 'script' ? 'script' : 'checklist'; },
    setSelectedDisp: function (disp) { arsUi.selectedDisp = disp || 'Scheduled'; },
    setGate: function (key, checked) {
      if (key === 'bluebook') arsUi.gateBlueBook = Boolean(checked);
      else if (key === 'portal') arsUi.gatePortalChecked = Boolean(checked);
      else if (key === 'ladder') arsUi.gateLadderChecked = Boolean(checked);
    },
    bumpDoubleDial: function () {
      arsUi.doubleDialCount = (arsUi.doubleDialCount % 2) + 1;
      return arsUi.doubleDialCount;
    },
    setChecklistFlag: function (key, val) {
      var map = {
        identity: 'chkIdentity',
        tenant: 'chkTenant',
        portalDate: 'chkPortalDate',
        ladder: 'chkLadder',
        gateCode: 'chkGateCode',
        wholeDay: 'chkWholeDay',
        confirmChannel: 'chkConfirmChannel',
        printedPermits: 'chkPrintedPermits',
        queuePermitEmail: 'queuePermitEmail',
        textlineSent: 'textlineSent'
      };
      if (map[key]) arsUi[map[key]] = Boolean(val);
    },
    setField: function (key, val) {
      if (key in arsUi) arsUi[key] = val;
    },
    toggleJurOverride: function () { arsUi.jurOverrideOpen = !arsUi.jurOverrideOpen; },
    setQrState: function (patch) {
      if (!patch) return;
      if (patch.decoding !== undefined) arsUi.qrDecoding = Boolean(patch.decoding);
      if (patch.statusMsg !== undefined) arsUi.qrStatusMsg = String(patch.statusMsg || '');
      if (patch.lastValue !== undefined) arsUi.qrLastValue = String(patch.lastValue || '');
      if (patch.engine !== undefined) arsUi.qrEngine = String(patch.engine || '');
    },
    setGeminiState: function (patch) {
      if (!patch) return;
      if (patch.loading !== undefined) arsUi.geminiLoading = Boolean(patch.loading);
      if (patch.error !== undefined) arsUi.geminiError = String(patch.error || '');
      if (patch.guide !== undefined) arsUi.geminiTransientGuide = patch.guide || null;
    },
    setBatchState: function (text, preview, fileName) {
      if (text !== undefined) arsUi.batchPasteText = String(text || '');
      if (preview !== undefined) arsUi.batchPreview = preview;
      if (fileName !== undefined) arsUi.batchFileName = String(fileName || '');
    },
    buildCurrentIpNote: buildCurrentIpNote,
    advanceAfterComplete: function (state, completedId) {
      var nextList = getFilteredArsJobs(state).filter(function (j) { return j && j.id !== completedId; });
      if (nextList.length) {
        arsUi.activeJobId = nextList[0].id;
        resetJobFormState(nextList[0]);
        return nextList[0];
      }
      arsUi.filter = 'all';
      var fallbackList = getFilteredArsJobs(state).filter(function (j) { return j && j.id !== completedId; });
      if (fallbackList.length) {
        arsUi.activeJobId = fallbackList[0].id;
        resetJobFormState(fallbackList[0]);
        return fallbackList[0];
      }
      arsUi.activeJobId = '';
      resetJobFormState(null);
      return null;
    }
  };
})(window);
