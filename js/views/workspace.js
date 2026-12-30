(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  function newInstanceId() {
    return 'mc-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  var wsUi = {
    mode: 'queue',
    selectedWfId: 'ipermit-invoice',
    widthMode: '5050',
    heightMode: 'fit',
    rightMode: 'docked',
    activePortalUrl: '',
    sopVisible: false,
    captureOpen: true,
    dailyTarget: 25,
    batchBaseline: 0,
    instanceId: newInstanceId(),
    ahtRunning: false,
    ahtStartMs: 0,
    ahtAccumMs: 0,
    ahtStartedAtMs: 0,
    lockCompany: false,
    lockedCompanyName: '',
    lockMuni: false,
    lockedMuniName: '',
    invSearch: '',
    invStatus: 'All',
    invDate: '',
    invFeesOnly: false,
    invReviewOnly: false,
    invShowAll: false,
    bizSearch: '',
    bizShowAll: false,
    bizCollapsed: false,
    lastRecordedBanner: null,
    fiSubWorkflow: 'standard',
    fiObCity: 'All',
    fiObStatus: 'Queued',
    fiObSearch: '',
    fiObActiveJobId: '',
    fiObNoteExpanded: false,
    fiObShowAll: false,
    fiEditingLogId: '',
    fiSelectedTags: [],
    fiCodebookTab: 'overview',
    fiCodebookFilter: 'all',
    fiCodebookSearch: '',
    fiLedgerFilter: 'all',
    fiLedgerSearch: '',
    fiLedgerExpandedIds: {},
    fiLedgerMineOnly: true,
    fiFollowUpExpanded: true,
    fiDraftAddress: '',
    fiDraftContractorCode: '',
    fiDraftPrefDate: '',
    fiDraftBackupDate: '',
    fiDraftLadder: 'No Ladder Needed',
    fiDraftPermitStatus: 'On Hand (Ready)',
    fiDraftDisposition: 'Final Scheduled',
    fiDraftJobSource: 'Phone Call',
    fiDraftInspectionType: 'Electrical',
    opsSearch: '',
    opsHubTab: 'workflows',
    opsCorrFilter: 'all',
    opsFilter: 'all',
    opsLayout: 'list',
    fiDraftSchedulingChannel: 'Portal Scheduling',
    fiDraftTemplateKey: 'phone-call',
    fiDraftSummaryNotes: '',
    fiSummaryNotesEdited: false,
    fiSectionHoOpen: true,
    fiSectionDetailsOpen: true,
    fiSectionSummaryOpen: true,
    fiActiveSection: 'ho',
    fiViewMode: 'focused',
    fiShowAllTags: false,
    fiGuidebookAckKey: '',
    fiGuidebookCollapsed: false,
    fiGuidebookAiCache: {},
    fiGuidebookAiLoadingKey: '',
    fiGeminiLoadingKey: '',
    fiGeminiTransientGuides: {},
    fiGeminiOpenKeys: {},
    fiLastSavedBanner: null,
    fiContractorMatches: [],
    fiContractorSearchLoading: false,
    fiContractorSearchError: '',
    fiContractorSearchSyncedAt: 0,
    fiLastInspectorSyncAt: 0,
    fiAtLiveLoading: false,
    fiAtLiveLoaded: false,
    fiAtLiveError: '',
    fiAtLiveSyncedAt: 0,
    fiAtLiveData: null,
    fiAtLastHash: '',
    fiAtSearchCompletedAt: 0,
    fiAtStateFilter: 'all',
    fiAtExplorerBases: [],
    fiAtExplorerBaseId: 'app2IR5bEsg3r9FHh',
    fiAtExplorerTables: [],
    fiAtExplorerTableId: '',
    fiAtExplorerRecords: [],
    fiAtExplorerSearch: '',
    fiAtExplorerLoading: false,
    fiAtExplorerError: '',
    paDraftJobId: '',
    paDraftHomeowner: '',
    paDraftScope: '',
    paDraftStatus: 'Submitted',
    paDraftNotes: '',
    paSectionSitePlanOpen: true,
    paSectionPdfOpen: true,
    paSectionNotesOpen: true,
    paLastSavedBanner: null,
    paSiteImageUrl: '',
    paSiteImageDataUrl: '',
    paSiteImageMeta: null,
    paSitePlanReady: false,
    paSitePlanFileName: '',
    paDraftJobType: 'changeout',
    paDraftBuildingType: 'SFR',
    paPropertyMapDataUrl: '',
    paPropertyMapMeta: null,
    paMapViewMode: 'aerial',
    paSiteCoords: null,
    paSiteFtPerPx: 0.35
  };

  var FI_QUICK_TAGS = [
    'HIGH PRIORITY',
    'CALL H/O',
    'CALL INSPECTOR',
    'CALL CONTRACTOR TO BOOK LADDER',
    'ADDITIONAL INFORMATION NEEDED',
    'ACCT ON HOLD'
  ];

  function isFiStandardActive() {
    return wsUi.mode === 'active' && wsUi.selectedWfId === 'ipermit-final-inspection' && wsUi.fiSubWorkflow !== 'outbound';
  }

  function isFiFullBleedActive() {
    return wsUi.mode === 'active' && wsUi.selectedWfId === 'ipermit-final-inspection';
  }

  function getFiAirtableSyncMeta() {
    var cb = getCombinedFiCodebook();
    return {
      isLive: Boolean(cb && cb.isLive),
      loading: Boolean(wsUi.fiAtLiveLoading),
      loaded: Boolean(wsUi.fiAtLiveLoaded),
      error: String(wsUi.fiAtLiveError || ''),
      syncedAt: Number(wsUi.fiAtLiveSyncedAt || (cb && cb.syncedAt) || 0),
      syncedClock: wsUi.fiAtLiveSyncedAt ? formatSyncClock(wsUi.fiAtLiveSyncedAt) : '',
      cityCount: (cb && Array.isArray(cb.cities)) ? cb.cities.length : 0,
      contractorCount: (cb && Array.isArray(cb.contractors)) ? cb.contractors.length : 0
    };
  }

  function countUnfilledFiPlaceholders(text) {
    var m = String(text || '').match(/\[[A-Z0-9 _/\-#]+\]/g);
    return m ? m.length : 0;
  }

  function formatFiTopSlaText(sec, running) {
    var s = Math.max(0, Number(sec) || 0);
    if (!running && s === 0) return '⏱ SLA: Waiting for Phone #';
    var label = s <= 240 ? 'PASS' : (s <= 300 ? 'WARN' : 'OVER');
    return '⏱ SLA: ' + label + ' · ' + formatMmSs(s);
  }

  function getFiTopSlaClass(sec, running) {
    var s = Math.max(0, Number(sec) || 0);
    if (!running && s === 0) return 'fi-sla-pill is-waiting tabular';
    if (s <= 240) return 'fi-sla-pill is-active tabular';
    return 'fi-sla-pill is-warn tabular';
  }

  function usesAirtableCodebook(wfId) {
    return wfId === 'ipermit-final-inspection' || wfId === 'ipermit-permit-application';
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getOperationalWorkflows() {
    var all = (Solari.Store && Solari.Store.getAllProjects) ? Solari.Store.getAllProjects() : [];
    var nonInternal = all.filter(function (p) { return p && !p.internal; });
    var preferredOrder = [
      'ipermit-invoice',
      'ipermit-final-inspection',
      'ipermit-permit-application',
      'ipermit-auditing',
      'ipermit-mailing'
    ];
    nonInternal.sort(function (a, b) {
      var ia = preferredOrder.indexOf(a.id);
      var ib = preferredOrder.indexOf(b.id);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return String(a.client + ' ' + a.name).localeCompare(String(b.client + ' ' + b.name));
    });
    return nonInternal;
  }

  function getPortalsForWorkflow(wfId) {
    if (wfId === 'ipermit-invoice' && Solari.Data && Array.isArray(Solari.Data.INVOICING_TOOLS)) {
      return Solari.Data.INVOICING_TOOLS;
    }
    if (wfId === 'ipermit-final-inspection') {
      return [
        {
          id: 'tool-fi-ipermit-pro',
          shortLabel: 'iPermit Pro',
          label: 'iPermit Pro Portal',
          url: 'https://ipermitpro.com',
          note: 'Primary permit management, status boxes & scheduling'
        },
        {
          id: 'tool-fi-airtable',
          shortLabel: 'Airtable',
          label: 'Airtable Codebook',
          url: 'https://airtable.com/app2IR5bEsg3r9FHh',
          note: 'City & contractor scheduling guides, ladder & channel rules'
        },
        {
          id: 'tool-fi-zoho',
          shortLabel: 'Zoho CRM',
          label: 'Zoho CRM (Job Records)',
          url: 'https://one.zoho.com/zohoone/ipermit/home/cxapp/crm-194813000000002071/org746745924',
          note: 'Job records & historical installation photos'
        },
        {
          id: 'tool-fi-ringcentral',
          shortLabel: 'RingCentral',
          label: 'RingCentral & Textline',
          url: 'https://app.ringcentral.com',
          note: '855-742-8171 calls, voicemails & homeowner SMS confirmations'
        }
      ];
    }
    if (wfId === 'ipermit-permit-application') {
      return [
        {
          id: 'tool-pa-ipermit-pro',
          shortLabel: 'iPermit Pro',
          label: 'iPermit Pro Portal',
          url: 'https://ipermitpro.com',
          note: 'Permit application intake, status boxes & document upload'
        },
        {
          id: 'tool-pa-airtable',
          shortLabel: 'Airtable',
          label: 'Airtable Codebook',
          url: 'https://airtable.com/app2IR5bEsg3r9FHh',
          note: 'City & contractor permitting guides, rules & checklists'
        },
        {
          id: 'tool-pa-zoho',
          shortLabel: 'Zoho CRM',
          label: 'Zoho CRM (Job Records)',
          url: 'https://one.zoho.com/zohoone/ipermit/home/cxapp/crm-194813000000002071/org746745924',
          note: 'Job records & site photos'
        },
        {
          id: 'tool-pa-gearth',
          shortLabel: 'Google Earth',
          label: 'Google Earth Web',
          url: 'https://earth.google.com/web/',
          note: 'Aerial property lines, building footprint & distance ruler'
        }
      ];
    }
    return [
      {
        id: 'tool-zoho-crm',
        shortLabel: 'Zoho CRM · iPermit Portal',
        label: 'Zoho CRM · iPermit Portal',
        url: 'https://one.zoho.com/zohoone/ipermit/home/cxapp/crm-194813000000002071/org746745924/tab/Invoices/custom-view/4846992000010511331/list?filter_id=4846992001486834816&page=1',
        note: 'Client workflow queue'
      },
      {
        id: 'tool-qbo-portal',
        shortLabel: 'QuickBooks Online',
        label: 'QuickBooks Online',
        url: 'https://qbo.intuit.com/app/homepage',
        note: 'Billing & account check'
      }
    ];
  }

  function getAhtElapsedMs() {
    var base = wsUi.ahtAccumMs || 0;
    if (wsUi.ahtRunning && wsUi.ahtStartMs) {
      return base + Math.max(0, Date.now() - wsUi.ahtStartMs);
    }
    return base;
  }

  function getAhtElapsedSec() {
    return Math.round(getAhtElapsedMs() / 1000);
  }

  function formatMmSs(totalSec) {
    var sec = Math.max(0, Math.round(Number(totalSec) || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function formatSlaStatus(sec) {
    var s = Math.max(0, Number(sec) || 0);
    var mins = (s / 60).toFixed(1);
    var pass = s <= 300;
    return (pass ? 'PASS' : 'WATCH') + ' (' + mins + 'm / 5.0m target · AHT ' + formatMmSs(s) + ')';
  }

  function startAht(autoFromInput) {
    if (autoFromInput && (wsUi.ahtRunning || wsUi.ahtAccumMs > 0)) return false;
    if (!wsUi.ahtRunning) {
      wsUi.ahtRunning = true;
      wsUi.ahtStartMs = Date.now();
      if (!wsUi.ahtStartedAtMs) wsUi.ahtStartedAtMs = Date.now();
    }
    return true;
  }

  function pauseAht() {
    if (wsUi.ahtRunning && wsUi.ahtStartMs) {
      wsUi.ahtAccumMs = (wsUi.ahtAccumMs || 0) + Math.max(0, Date.now() - wsUi.ahtStartMs);
      wsUi.ahtRunning = false;
      wsUi.ahtStartMs = 0;
    }
  }

  function resetAht(keepRunning) {
    wsUi.ahtAccumMs = 0;
    wsUi.instanceId = newInstanceId();
    if (keepRunning) {
      wsUi.ahtRunning = true;
      wsUi.ahtStartMs = Date.now();
      wsUi.ahtStartedAtMs = Date.now();
    } else {
      wsUi.ahtRunning = false;
      wsUi.ahtStartMs = 0;
      wsUi.ahtStartedAtMs = 0;
    }
  }

  function startMission(wfId) {
    var workflows = getOperationalWorkflows();
    var wf = workflows.find(function (w) { return w.id === wfId; }) || workflows[0];
    wsUi.selectedWfId = wf ? wf.id : wfId;
    wsUi.mode = 'active';
    wsUi.sopVisible = false;
    var portals = getPortalsForWorkflow(wsUi.selectedWfId);
    wsUi.activePortalUrl = (portals[0] && portals[0].url) || '';
    if (wsUi.selectedWfId === 'ipermit-final-inspection') {
      wsUi.fiSubWorkflow = 'standard';
      resetFiDrafts();
      wsUi.fiCodebookTab = 'overview';
      wsUi.rightMode = 'airtable';
      resetAht(false);
      if (!wsUi.fiAtLiveLoaded && !wsUi.fiAtLiveLoading && Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled()) {
        fetchLiveFiAirtable(false);
      }
    } else if (wsUi.selectedWfId === 'ipermit-permit-application') {
      resetPaDrafts();
      wsUi.fiCodebookTab = 'overview';
      wsUi.rightMode = 'airtable';
      resetAht(false);
      if (!wsUi.fiAtLiveLoaded && !wsUi.fiAtLiveLoading && Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled()) {
        fetchLiveFiAirtable(false);
      }
    } else {
      if (wsUi.rightMode === 'airtable') {
        wsUi.rightMode = 'docked';
      }
      resetAht(true);
    }
    return wsUi.selectedWfId;
  }

  function computeAirtableBundleHash(res) {
    if (!res || !res.ok) return '';
    var c = Array.isArray(res.cities) ? res.cities : [];
    var ct = Array.isArray(res.contractors) ? res.contractors : [];
    var lg = Array.isArray(res.portalLogins) ? res.portalLogins : [];
    var ins = Array.isArray(res.inspectors) ? res.inspectors : [];
    var pr = Array.isArray(res.procedures) ? res.procedures : [];
    return [
      c.length, ct.length, lg.length, ins.length, pr.length,
      (c[0] && c[0].id) || '', (c[c.length - 1] && c[c.length - 1].city) || '',
      (ct[0] && ct[0].id) || '', (ct[ct.length - 1] && ct[ct.length - 1].contractor) || ''
    ].join('|');
  }

  function formatSyncClock(ms) {
    if (!ms) return '';
    try {
      return new Date(ms).toLocaleTimeString('en-US', { hour12: true, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch (e) {
      return '';
    }
  }

  function fetchLiveFiAirtable(forceRefresh, opts) {
    var silent = Boolean(opts && opts.silent);
    if (wsUi.fiAtLiveLoading) return Promise.resolve(wsUi.fiAtLiveData);
    if (!Solari.Store || !Solari.Store.fetchLiveAirtableFiCodebook) return Promise.resolve(null);
    wsUi.fiAtLiveLoading = true;
    if (!silent) wsUi.fiAtLiveError = '';
    return Solari.Store.fetchLiveAirtableFiCodebook(Boolean(forceRefresh)).then(function (res) {
      wsUi.fiAtLiveLoading = false;
      var changed = true;
      if (res && res.ok) {
        var nextHash = computeAirtableBundleHash(res);
        changed = !wsUi.fiAtLastHash || nextHash !== wsUi.fiAtLastHash;
        wsUi.fiAtLastHash = nextHash;
        wsUi.fiAtLiveData = res;
        wsUi.fiAtLiveLoaded = true;
        wsUi.fiAtLiveSyncedAt = res.syncedAt || Date.now();
        wsUi.fiAtSearchCompletedAt = Date.now();
        wsUi.fiAtLiveError = '';
      } else {
        wsUi.fiAtLiveError = (res && res.error) || 'Failed to load live Airtable codebook.';
      }
      if (wsUi.mode === 'active' && usesAirtableCodebook(wsUi.selectedWfId)) {
        if (silent && !changed) {
          var stampEl = document.getElementById('ws-fi-at-sync-stamp');
          if (stampEl && wsUi.fiAtLiveSyncedAt) {
            stampEl.textContent = '5s Live Sync · ' + formatSyncClock(wsUi.fiAtLiveSyncedAt);
          }
        } else if (Solari.UI && Solari.UI.renderAll) {
          Solari.UI.renderAll();
        }
      }
      return res;
    }).catch(function (err) {
      wsUi.fiAtLiveLoading = false;
      wsUi.fiAtLiveError = (err && err.message) || 'Failed to load live Airtable codebook.';
      if (!silent && wsUi.mode === 'active' && usesAirtableCodebook(wsUi.selectedWfId) && Solari.UI && Solari.UI.renderAll) {
        Solari.UI.renderAll();
      }
      return null;
    });
  }

  function resolveActiveSopCheatSheet(state, currentProj) {
    var wfId = (currentProj && currentProj.id) || 'ipermit-final-inspection';
    var isFinal = wfId === 'ipermit-final-inspection';
    var isOb = isFinal && wsUi.fiSubWorkflow === 'outbound';
    if (isOb) {
      return {
        label: 'ARS Outbound — Final Inspection',
        steps: [
          'Review Embedded Airtable Blue Book & launch the auto-identified Final Scheduling Portal BEFORE dialing.',
          'Check off the Pre-Call Verification Gate once portal dates & ladder policy are confirmed.',
          'Use Direct QR Decoder (Ctrl+V) or Ask Gemini for click-path steps, then log 1-click disposition & IP notation.'
        ]
      };
    }
    var customList = (state && Array.isArray(state.customSops)) ? state.customSops : [];
    var matchedCustom = customList.find(function (s) { return s && s.workflowId === wfId && Array.isArray(s.steps) && s.steps.length; });
    if (matchedCustom) {
      return { label: matchedCustom.title || currentProj.name, steps: matchedCustom.steps };
    }
    if (wfId === 'ipermit-invoice' && Solari.Data && Array.isArray(Solari.Data.INVOICING_SOP)) {
      return { label: currentProj.name || 'Invoicing', steps: Solari.Data.INVOICING_SOP };
    }
    var pb = (Solari.Data && Solari.Data.WORKSPACE_PLAYBOOKS && Solari.Data.WORKSPACE_PLAYBOOKS[wfId]) || null;
    return {
      label: (currentProj && currentProj.name) || 'Workflow',
      steps: (pb && Array.isArray(pb.steps) && pb.steps.length)
        ? pb.steps
        : [
            'Open client queue and verify intake completeness.',
            'Cross-check rates, permits, or municipal checklist.',
            'Validate quality standards & required attachments.',
            'Submit disposition via Operations Hub footer to record SLA/AHT.'
          ]
    };
  }

  function findMatchedContractorsByCode(codeQuery, contractorsList) {
    var raw = String(codeQuery || '').trim().toLowerCase();
    if (!raw) return [];
    var norm = raw.replace(/[^a-z0-9]/g, '');
    var rawStripped = raw.replace(/^[a-z]{1,4}[-\s_]+/i, '').replace(/[^a-z0-9]/g, '');
    var stripped = rawStripped.length >= 3 ? rawStripped : '';
    var seen = {};
    var pool = [];
    var listToSearch = Array.isArray(contractorsList) ? contractorsList : getCombinedFiCodebook().contractors;
    (wsUi.fiContractorMatches || []).concat(listToSearch || []).forEach(function (ct) {
      if (!ct || !ct.contractor) return;
      var k = String(ct.id || ct.contractor).toLowerCase();
      if (seen[k]) return;
      seen[k] = true;
      pool.push(ct);
    });
    var scored = [];
    pool.forEach(function (ct) {
      var nameLow = String(ct.contractor || '').toLowerCase();
      var nameNorm = nameLow.replace(/[^a-z0-9]/g, '');
      var codePrimary = String(ct.contractorCode || '').toLowerCase();
      var codesArr = Array.isArray(ct.contractorCodes) ? ct.contractorCodes.map(function (c) { return String(c || '').toLowerCase(); }) : [];
      if (!codePrimary) {
        var parens = String(ct.contractor || '').match(/\(([^)]+)\)/g) || [];
        parens.forEach(function (p) {
          var inner = p.replace(/[()]/g, '').trim().toLowerCase();
          if (inner) codesArr.push(inner);
        });
      } else if (codesArr.indexOf(codePrimary) === -1) {
        codesArr.unshift(codePrimary);
      }
      var score = 0;
      var exact = false;
      var strippedExact = false;
      var partial = false;
      for (var i = 0; i < codesArr.length; i++) {
        var c = codesArr[i];
        var cNorm = c.replace(/[^a-z0-9]/g, '');
        var cStrippedRaw = c.replace(/^[a-z]{1,4}[-\s_]+/i, '').replace(/[^a-z0-9]/g, '');
        var cStripped = cStrippedRaw.length >= 3 ? cStrippedRaw : '';
        if (c === raw || (norm && cNorm === norm)) {
          exact = true;
          break;
        }
        if ((stripped && (cNorm === stripped || (cStripped && cStripped === stripped))) || (cStripped && norm && cStripped === norm)) {
          strippedExact = true;
        }
        if (
          c.indexOf(raw) !== -1 ||
          (norm && cNorm.indexOf(norm) !== -1) ||
          (stripped && cNorm.indexOf(stripped) !== -1) ||
          (cStripped && norm && cStripped.indexOf(norm) !== -1)
        ) {
          partial = true;
        }
      }
      if (exact) score = 100;
      else if (strippedExact) score = 90;
      else if (partial) score = 70;
      else if (nameLow.indexOf(raw) !== -1 || (norm && nameNorm.indexOf(norm) !== -1) || (stripped && nameNorm.indexOf(stripped) !== -1)) {
        score = 40;
      }
      if (score > 0) scored.push({ score: score, ct: ct });
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    return scored.map(function (x) { return x.ct; });
  }

  function exitMission() {
    pauseAht();
    wsUi.fiSubWorkflow = 'standard';
    wsUi.mode = 'queue';
  }

  function getUsTodayDate(tz) {
    var dk = Solari.Time.getDateKeyInZone(Solari.Time.now(), tz || 'America/Los_Angeles');
    var p = dk.split('-');
    return p.length === 3 ? (Number(p[1]) + '/' + Number(p[2]) + '/' + ptsYear(p[0])) : dk;
  }

  function ptsYear(y) {
    return y;
  }

  function getFilteredInvoicingRecords(state) {
    var list = (state.invoicingTracker || []).slice();
    var q = String(wsUi.invSearch || '').trim().toLowerCase();
    var stFilter = wsUi.invStatus || 'All';
    var dateFilter = String(wsUi.invDate || '').trim();
    var feesOnly = Boolean(wsUi.invFeesOnly);
    var reviewOnly = Boolean(wsUi.invReviewOnly);
    return list.filter(function (r) {
      if (!r) return false;
      var normSt = (!r.status || r.status === 'Completed') ? 'Invoiced' : String(r.status);
      if (stFilter !== 'All' && normSt !== stFilter) return false;
      if (dateFilter && String(r.date || '').trim() !== dateFilter) return false;
      if (feesOnly && !r.feesInExt && !r.heldForJenReview) return false;
      if (reviewOnly && !r.needsReview && !r.heldForJenReview) return false;
      if (q) {
        var hay = (r.jobId + ' ' + r.company + ' ' + r.qbInvoiceNumber + ' ' + r.notes + ' ' + (r.reviewNote || '') + ' ' + normSt).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function getTodayCompletedCount(state, emp, wfId, tz) {
    var todayIso = Solari.Time.getDateKeyInZone(Solari.Time.now(), tz || state.selectedTimezone || 'America/Los_Angeles');
    var todayUs = getUsTodayDate(tz || state.selectedTimezone);
    if (wfId === 'ipermit-invoice') {
      return (state.invoicingTracker || []).filter(function (r) {
        if (!r) return false;
        var rDate = String(r.date || '').trim();
        var rIso = r.completedAt ? Solari.Time.getDateKeyInZone(r.completedAt, tz || state.selectedTimezone) : '';
        return rIso === todayIso || rDate === todayUs;
      }).length;
    }
    return (state.workspaceLogs || []).filter(function (l) {
      return l && l.workflowId === wfId && l.employeeId === emp.id && Solari.Time.getDateKeyInZone(l.createdAt || Solari.Time.now(), tz || state.selectedTimezone) === todayIso;
    }).length;
  }

  var WORKFLOW_SUBTITLES = {
    'ipermit-invoice': 'Billing verification, QuickBooks invoice entry & fee checks',
    'ipermit-final-inspection': 'Final inspection scheduling, city compliance & CA outbound dialer',
    'ipermit-permit-application': 'Municipal permit filing, CSLB checks & digital site plan prep',
    'ipermit-auditing': 'Quality assurance review, compliance & audit verification',
    'ipermit-mailing': 'CF1R packet compilation, homeowner emails & PaperCut mailouts'
  };

  function renderQueueSelector(state, emp) {
    var workflows = getOperationalWorkflows();
    var tz = (emp && emp.timezone) || state.selectedTimezone || 'America/Los_Angeles';
    var fiObQueuedCount = (state.fiOutboundQueue || []).filter(function (j) {
      if (!j || !j.jobNumber) return false;
      if (Solari.Store && Solari.Store.isExcludedRiversideRow && Solari.Store.isExcludedRiversideRow(j)) return false;
      if (Number(j.completedAt) > 0 || Boolean(j.completedById)) return false;
      return Number(j.numberOfCalls || 0) === 0 && (String(j.queueStatus || 'Queued') === 'Queued' || j.queueStatus === 'In Progress');
    }).length;

    var enriched = workflows.map(function (wf) {
      var count = wf.id === 'ipermit-invoice'
        ? (state.invoicingTracker || []).length
        : (state.workspaceLogs || []).filter(function (l) {
            return l && l.workflowId === wf.id && (Solari.Store.isSupervisorOrUp() || l.employeeId === emp.id);
          }).length;
      var todayDone = getTodayCompletedCount(state, emp, wf.id, tz);
      var outboundCount = wf.id === 'ipermit-final-inspection' ? fiObQueuedCount : 0;
      var subtitle = WORKFLOW_SUBTITLES[wf.id] || (wf.description || 'Active client workflow queue');
      return {
        wf: wf,
        client: String(wf.client || 'Solari').trim(),
        name: String(wf.name || wf.id).trim(),
        subtitle: subtitle,
        count: count,
        todayDone: todayDone,
        outboundCount: outboundCount
      };
    });

    // Global KPI summary across all allocated workflows
    var uniqueClientsSet = {};
    var totalLoggedAll = 0;
    var totalTodayAll = 0;
    enriched.forEach(function (item) {
      uniqueClientsSet[item.client] = true;
      totalLoggedAll += item.count;
      totalTodayAll += item.todayDone;
    });
    var clientCount = Object.keys(uniqueClientsSet).length;
    var withHistoryCount = enriched.filter(function (item) { return item.count > 0; }).length;
    var withOutboundCount = enriched.filter(function (item) { return item.outboundCount > 0 || item.wf.id === 'ipermit-final-inspection'; }).length;

    var q = String(wsUi.opsSearch || '').trim().toLowerCase();
    var activeFilter = wsUi.opsFilter || 'all';
    var activeLayout = wsUi.opsLayout === 'grid' ? 'grid' : 'list';

    var filtered = enriched.filter(function (item) {
      if (activeFilter === 'history' && item.count <= 0) return false;
      if (activeFilter === 'outbound' && !(item.outboundCount > 0 || item.wf.id === 'ipermit-final-inspection')) return false;
      if (q) {
        var hay = (item.client + ' ' + item.name + ' ' + item.subtitle).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    // Group filtered workflows by Client
    var clientOrder = [];
    var byClient = {};
    filtered.forEach(function (item) {
      if (!byClient[item.client]) {
        byClient[item.client] = [];
        clientOrder.push(item.client);
      }
      byClient[item.client].push(item);
    });

    var fmtComma = function (n) { return Number(n || 0).toLocaleString('en-US'); };

    var isSupHub = Boolean(Solari.Store && Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp());

    var clientGroupsHtml = clientOrder.map(function (cName) {
      var items = byClient[cName];
      var mono = cName.slice(0, 2).toUpperCase();
      var rowsHtml = items.map(function (item) {
        var isFi = item.wf.id === 'ipermit-final-inspection';
        return '<div class="ops-wf-row">' +
          '<div class="ops-wf-info">' +
            '<div class="ops-wf-name">' + esc(item.name) + '</div>' +
            '<div class="ops-wf-sub">' + esc(item.subtitle) + '</div>' +
          '</div>' +
          '<div class="ops-wf-metrics tabular">' +
            '<div class="ops-wf-metric">' +
              '<span class="ops-wf-metric-val">' + esc(fmtComma(item.count)) + '</span>' +
              '<span class="ops-wf-metric-lbl">Total logged</span>' +
            '</div>' +
            '<div class="ops-wf-metric">' +
              '<span class="ops-wf-metric-val' + (item.todayDone > 0 ? ' is-active' : '') + '">' + esc(fmtComma(item.todayDone)) + '</span>' +
              '<span class="ops-wf-metric-lbl">Today</span>' +
            '</div>' +
          '</div>' +
          '<div class="ops-wf-actions">' +
            (isFi
              ? '<button type="button" class="btn btn-secondary btn-sm ops-secondary-btn" data-action="ws-mc-start-outbound">📞 ARS Outbound (' + esc(fmtComma(item.outboundCount)) + ')</button>'
              : '') +
            '<button type="button" class="mc-start-btn" data-action="ws-mc-start" data-wf-id="' + esc(item.wf.id) + '">Start Recording &rarr;</button>' +
          '</div>' +
        '</div>';
      }).join('');

      return '<section class="ops-client-card" data-ops-client="' + esc(cName) + '">' +
        '<div class="ops-client-head">' +
          '<div class="ops-client-head-left">' +
            '<span class="ops-client-mono" aria-hidden="true">' + esc(mono) + '</span>' +
            '<h2 class="ops-client-name">' + esc(cName) + '</h2>' +
            '<div class="ops-client-pills">' +
              '<span class="ops-pill ops-pill-green">100% Allocated</span>' +
              '<span class="ops-pill ops-pill-neutral">Side-by-Side Browser Recorder</span>' +
              (Solari.RingCentral && Solari.RingCentral.renderTopPill ? Solari.RingCentral.renderTopPill() : '') +
              (function () {
                var canEd = canEditLedger();
                var meId = emp ? emp.id : '';
                var pendCnt = ((state && state.ledgerCorrectionRequests) || []).filter(function (r) {
                  return r && r.status === 'Pending' && (canEd || r.requestedById === meId);
                }).length;
                return '<button type="button" class="ops-pill ops-corr-pill-btn' + (pendCnt > 0 ? ' has-pending' : ' ops-pill-neutral') + '" data-action="ws-ops-tab" data-tab="corrections">📝 Correction Requests (' + pendCnt + ')</button>';
              })() +
            '</div>' +
          '</div>' +
          '<span class="ops-client-count tabular">' + items.length + ' workflow' + (items.length === 1 ? '' : 's') + '</span>' +
        '</div>' +
        (activeLayout === 'list'
          ? '<div class="ops-list-colhead" aria-hidden="true"><span>Workflow</span><span class="ops-colhead-metrics"><span>Total Logged</span><span>Today</span></span><span style="text-align:right;">Actions</span></div>'
          : '') +
        '<div class="ops-wf-container is-' + activeLayout + '">' + rowsHtml + '</div>' +
      '</section>';
    }).join('');

    return '<div class="mc-queue-shell">' +
      '<div class="ops-hub-wrap">' +
        '<div class="ops-hub-header">' +
          '<div>' +
            '<h1 class="mc-queue-title">Operations Hub</h1>' +
            '<p class="mc-queue-sub">Select an active client workflow queue to start a recording session.</p>' +
          '</div>' +
          '<div class="ops-hub-header-actions">' +
            (isSupHub
              ? '<button type="button" class="btn btn-secondary btn-sm ops-secondary-btn" data-action="ars-open-batch-import" title="Supervisor-only: Import Excel (.xlsx) or CSV batch from iPermit Pro Portal (IPP)">📥 Import IPP Batch</button>'
              : '') +
            '<button type="button" class="btn btn-secondary btn-sm ops-secondary-btn" data-view-jump="client-reporting">📊 Client Reporting &rarr;</button>' +
          '</div>' +
        '</div>' +

        (function () {
          var canEd = canEditLedger();
          var meId = emp ? emp.id : '';
          var allR = ((state && state.ledgerCorrectionRequests) || []).filter(function (r) {
            return r && (canEd || r.requestedById === meId);
          });
          var pendR = allR.filter(function (r) { return r.status === 'Pending'; }).length;
          var curOpsTab = wsUi.opsHubTab === 'corrections' ? 'corrections' : 'workflows';
          return '<div class="am-tabs" style="margin:0 0 12px 0;">' +
            '<button type="button" class="am-tab' + (curOpsTab === 'workflows' ? ' active' : '') + '" data-action="ws-ops-tab" data-tab="workflows">⚡ Workflows &amp; Side-by-Side Browser</button>' +
            '<button type="button" class="am-tab' + (curOpsTab === 'corrections' ? ' active' : '') + '" data-action="ws-ops-tab" data-tab="corrections">📝 Correction Requests (' + pendR + (canEd ? (' pending · ' + allR.length + ' total') : '') + ')</button>' +
          '</div>';
        })() +
        (wsUi.opsHubTab === 'corrections'
          ? (function () {
              var canEd = canEditLedger();
              var meId = emp ? emp.id : '';
              var flt = wsUi.opsCorrFilter || 'all';
              var rowsArr = ((state && state.ledgerCorrectionRequests) || []).filter(function (r) {
                if (!r) return false;
                if (!canEd && r.requestedById !== meId) return false;
                if (flt !== 'all' && r.ledgerType !== flt) return false;
                return true;
              }).slice().sort(function (a, b) {
                var aP = a.status === 'Pending' ? 0 : 1;
                var bP = b.status === 'Pending' ? 0 : 1;
                if (aP !== bP) return aP - bP;
                return Number(b.requestedAt || 0) - Number(a.requestedAt || 0);
              });
              var typeLbl = function (t) {
                return t === 'invoicing' ? 'Invoicing' : (t === 'final-inspection' ? 'FI Standard' : (t === 'ars-outbound' ? 'ARS Outbound' : 'Standard'));
              };
              var tabsHtml = [['all', 'All Workflows'], ['invoicing', 'Invoicing'], ['final-inspection', 'FI Standard'], ['ars-outbound', 'ARS Outbound'], ['standard', 'Standard']].map(function (pr) {
                return '<button type="button" class="ops-filter-pill' + (flt === pr[0] ? ' active' : '') + '" data-action="ws-ops-corr-filter" data-filter="' + pr[0] + '">' + esc(pr[1]) + '</button>';
              }).join('');
              var trs = rowsArr.map(function (r) {
                var stCls = r.status === 'Approved' ? 'status-in' : (r.status === 'Rejected' ? 'status-late' : 'status-break');
                var diffs = Object.keys(r.proposedChanges || {}).map(function (k) {
                  var oldV = (r.currentSnapshot && r.currentSnapshot[k] != null) ? r.currentSnapshot[k] : '';
                  return '<div><code>' + esc(k) + '</code>: <span class="muted">"' + esc(oldV) + '"</span> → <strong>"' + esc(r.proposedChanges[k]) + '"</strong></div>';
                }).join('');
                var dt = r.requestedAt ? new Date(r.requestedAt).toLocaleString() : '';
                var actHtml = (canEd && r.status === 'Pending')
                  ? '<div style="display:flex; flex-direction:column; gap:5px; min-width:190px;">' +
                      '<input id="ws-ops-corr-note-' + esc(r.id) + '" class="input" type="text" placeholder="Reviewer note (optional)" style="padding:4px 6px; font-size:11.5px;" />' +
                      '<div style="display:flex; gap:5px; justify-content:flex-end; flex-wrap:wrap;">' +
                        '<button type="button" class="btn btn-emerald btn-xs" data-action="ws-corr-approve" data-req-id="' + esc(r.id) + '" data-inline="1">✓ Approve &amp; Apply</button>' +
                        '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-corr-edit-approve" data-req-id="' + esc(r.id) + '">✎ Edit</button>' +
                        '<button type="button" class="btn btn-ghost btn-xs danger-text" data-action="ws-corr-reject" data-req-id="' + esc(r.id) + '" data-inline="1">Reject</button>' +
                      '</div>' +
                    '</div>'
                  : '<div><span class="status-pill ' + stCls + '" style="font-size:10.5px;">' + esc(r.status) + '</span>' +
                      (r.reviewedByName ? '<div class="muted" style="font-size:10.5px; margin-top:3px;">by ' + esc(r.reviewedByName) + '</div>' : '') +
                      (r.reviewNote ? '<div style="font-size:10.5px; margin-top:2px;">Note: ' + esc(r.reviewNote) + '</div>' : '') +
                    '</div>';
                return '<tr>' +
                  '<td style="white-space:nowrap;"><strong>' + esc(r.refLabel || r.recordId) + '</strong><div class="muted" style="font-size:11px;">' + esc(typeLbl(r.ledgerType)) + '</div><div class="muted" style="font-size:10.5px;">' + esc(dt) + '</div></td>' +
                  '<td><strong>' + esc(r.requestedByName || 'Agent') + '</strong><div class="muted" style="font-size:11.5px; margin-top:2px;">Reason: ' + esc(r.reason || '—') + '</div></td>' +
                  '<td style="font-size:11.5px;">' + (diffs || '<span class="muted">—</span>') + '</td>' +
                  '<td style="text-align:right; vertical-align:top;">' + actHtml + '</td>' +
                '</tr>';
              }).join('');
              return '<div class="card" style="margin:0;">' +
                '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
                  '<div><h2 class="card-title" style="margin:0;">' + (canEd ? '📝 Ledger Correction Requests Queue' : '📝 My Ledger Correction Requests') + '</h2>' +
                  '<div class="muted" style="font-size:11.5px;">' + (canEd ? 'Review, edit &amp; apply, or reject agent correction requests. New requests also post to Rocket.Chat <code>#jobcorrections</code>.' : 'Track the approval status and reviewer notes for your submitted correction requests.') + '</div></div>' +
                  '<div class="ops-filter-pills">' + tabsHtml + '</div>' +
                '</div>' +
                '<div class="table-wrap"><table><thead><tr><th>Record</th><th>Requester &amp; Reason</th><th>Proposed Changes</th><th style="text-align:right;">' + (canEd ? 'Review Action' : 'Status') + '</th></tr></thead><tbody>' +
                  (trs || '<tr><td colspan="4" class="empty-state" style="padding:26px;">No ledger correction requests match this filter.</td></tr>') +
                '</tbody></table></div>' +
              '</div>';
            })()
          : (
        '<div class="ops-kpi-strip">' +
          '<div class="ops-kpi-card">' +
            '<div class="ops-kpi-lbl">Allocated Workflows</div>' +
            '<div class="ops-kpi-val tabular">' + esc(fmtComma(workflows.length)) + '</div>' +
            '<div class="ops-kpi-meta">across ' + clientCount + ' client' + (clientCount === 1 ? '' : 's') + '</div>' +
          '</div>' +
          '<div class="ops-kpi-card">' +
            '<div class="ops-kpi-lbl">Total Logged</div>' +
            '<div class="ops-kpi-val tabular">' + esc(fmtComma(totalLoggedAll)) + '</div>' +
            '<div class="ops-kpi-meta">sessions</div>' +
          '</div>' +
          '<div class="ops-kpi-card">' +
            '<div class="ops-kpi-lbl">Logged Today</div>' +
            '<div class="ops-kpi-val tabular">' + esc(fmtComma(totalTodayAll)) + '</div>' +
            '<div class="ops-kpi-meta">so far</div>' +
          '</div>' +
          '<div class="ops-kpi-card">' +
            '<div class="ops-kpi-lbl">Outbound Queue</div>' +
            '<div class="ops-kpi-val tabular">' + esc(fmtComma(fiObQueuedCount)) + '</div>' +
            '<div class="ops-kpi-meta">CA calls pending</div>' +
          '</div>' +
        '</div>' +

        '<div class="ops-toolbar">' +
          '<div class="ops-search-wrap">' +
            '<svg class="ops-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>' +
            '<input id="ws-ops-search" class="input ops-search-input" type="search" placeholder="Filter workflows..." value="' + esc(wsUi.opsSearch || '') + '" autocomplete="off" />' +
          '</div>' +
          '<div class="ops-toolbar-right">' +
            '<div class="ops-filter-pills" role="group" aria-label="Workflow filters">' +
              '<button type="button" class="ops-filter-pill' + (activeFilter === 'all' ? ' active' : '') + '" data-action="ws-ops-filter" data-filter="all">All <span class="tabular">(' + workflows.length + ')</span></button>' +
              '<button type="button" class="ops-filter-pill' + (activeFilter === 'history' ? ' active' : '') + '" data-action="ws-ops-filter" data-filter="history">With History <span class="tabular">(' + withHistoryCount + ')</span></button>' +
              '<button type="button" class="ops-filter-pill' + (activeFilter === 'outbound' ? ' active' : '') + '" data-action="ws-ops-filter" data-filter="outbound">Has Outbound <span class="tabular">(' + withOutboundCount + ')</span></button>' +
            '</div>' +
            '<div class="ops-layout-toggle" role="group" aria-label="Layout view">' +
              '<button type="button" class="ops-layout-btn' + (activeLayout === 'list' ? ' active' : '') + '" data-action="ws-ops-layout" data-layout="list" aria-pressed="' + (activeLayout === 'list' ? 'true' : 'false') + '">List</button>' +
              '<button type="button" class="ops-layout-btn' + (activeLayout === 'grid' ? ' active' : '') + '" data-action="ws-ops-layout" data-layout="grid" aria-pressed="' + (activeLayout === 'grid' ? 'true' : 'false') + '">Grid</button>' +
            '</div>' +
          '</div>' +
        '</div>' +

        (clientGroupsHtml || '<div class="ops-empty-card">No allocated workflows match "' + esc(wsUi.opsSearch || activeFilter) + '". <button type="button" class="btn btn-secondary btn-xs" style="margin-left:8px;" data-action="ws-ops-reset-filters">Reset Filters</button></div>')
          )) +
      '</div>' +
    '</div>';
  }

  function buildLedgerBusinessSummary(records) {
    var map = {};
    (records || []).forEach(function (r) {
      if (!r) return;
      var comp = String(r.company || 'Unspecified').trim() || 'Unspecified';
      if (!map[comp]) {
        map[comp] = { company: comp, total: 0, invoiced: 0, onHold: 0, flagged: 0, ahtSum: 0, ahtCnt: 0, avgAhtSec: 0 };
      }
      var b = map[comp];
      b.total++;
      var st = (!r.status || r.status === 'Completed') ? 'Invoiced' : r.status;
      if (st === 'Invoiced') b.invoiced++;
      else if (st === 'On Hold') b.onHold++;
      if (r.needsReview || r.heldForJenReview || r.feesInExt) b.flagged++;
      if (Number(r.handlingSec) > 0) {
        b.ahtSum += Number(r.handlingSec);
        b.ahtCnt++;
      }
    });
    return Object.keys(map).map(function (k) {
      var b = map[k];
      b.avgAhtSec = b.ahtCnt ? Math.round(b.ahtSum / b.ahtCnt) : 0;
      return b;
    }).sort(function (a, b) {
      return b.total - a.total || a.company.localeCompare(b.company);
    });
  }

  function canEditLedger() {
    return Boolean(Solari.Store && Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp());
  }

  function getPendingCorrectionMap(state, ledgerType) {
    var map = {};
    var canEdit = canEditLedger();
    var emp = (Solari.Store && Solari.Store.getActiveEmployee) ? Solari.Store.getActiveEmployee() : null;
    var empId = emp ? emp.id : '';
    ((state && state.ledgerCorrectionRequests) || []).forEach(function (r) {
      if (!r || r.status !== 'Pending') return;
      if (ledgerType && r.ledgerType !== ledgerType) return;
      if (!canEdit && r.requestedById && r.requestedById !== empId) return;
      map[r.recordId] = r;
    });
    return map;
  }

  function renderCorrectionQueueBar(state, ledgerType, emp) {
    var canEdit = canEditLedger();
    var me = emp || ((Solari.Store && Solari.Store.getActiveEmployee) ? Solari.Store.getActiveEmployee() : null);
    var myId = me ? me.id : '';
    var allReqs = (state && Array.isArray(state.ledgerCorrectionRequests)) ? state.ledgerCorrectionRequests : [];
    var relevant = canEdit ? allReqs : allReqs.filter(function (r) { return r && r.requestedById === myId; });
    var ledgerPending = relevant.filter(function (r) { return r && r.status === 'Pending' && r.ledgerType === ledgerType; }).length;
    var totalPending = relevant.filter(function (r) { return r && r.status === 'Pending'; }).length;
    var totalCount = relevant.length;
    if (!canEdit && totalCount === 0) {
      return '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; padding:6px 10px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border); font-size:11.5px;">' +
        '<span class="muted">🔒 Direct ledger edits &amp; removals are restricted to <strong>Supervisor, QA &amp; up</strong>. Use <strong>Request</strong> on any row to propose a correction.</span>' +
      '</div>';
    }
    var btnLabel = canEdit
      ? ('📝 Review Correction Requests (' + ledgerPending + ' here' + (totalPending !== ledgerPending ? (' · ' + totalPending + ' total') : '') + ')')
      : ('📝 My Correction Requests (' + totalPending + ' pending · ' + totalCount + ' total)');
    return '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; padding:6px 10px; border-radius:8px; background:' + (ledgerPending > 0 ? 'rgba(245,158,11,0.10)' : 'var(--surface-subtle)') + '; border:1px solid ' + (ledgerPending > 0 ? 'rgba(245,158,11,0.45)' : 'var(--border)') + '; font-size:11.5px;">' +
      '<span class="muted">' + (canEdit
        ? '✓ <strong>Supervisor / QA Edit Access</strong> — use <strong>✎ Edit</strong> on any row for audited corrections.'
        : '🔒 Direct edits are restricted to <strong>Supervisor, QA &amp; up</strong>. Track your submitted requests here.') + '</span>' +
      '<button type="button" class="btn ' + (ledgerPending > 0 ? 'btn-primary' : 'btn-secondary') + ' btn-xs" data-action="ws-open-correction-queue" data-ledger-type="' + esc(ledgerType) + '">' + esc(btnLabel) + '</button>' +
    '</div>';
  }

  function renderInvoicingLedger(state) {
    var filtered = getFilteredInvoicingRecords(state);
    var allInv = state.invoicingTracker || [];
    var allBusinesses = buildLedgerBusinessSummary(filtered);
    var bizQ = String(wsUi.bizSearch || '').trim().toLowerCase();
    var bizMatches = bizQ
      ? allBusinesses.filter(function (b) { return b.company.toLowerCase().indexOf(bizQ) !== -1; })
      : allBusinesses;
    var visibleBiz = wsUi.bizShowAll ? bizMatches : bizMatches.slice(0, 12);
    var bizCardsHtml = visibleBiz.map(function (b) {
      return '<button type="button" data-action="open-business-summary" data-business="' + esc(b.company) + '" data-scope="ledger" style="text-align:left; background:var(--surface, #fff); border:1px solid var(--border); border-radius:8px; padding:8px 10px; cursor:pointer; display:flex; flex-direction:column; gap:5px; transition:border-color 0.15s;" title="Click to summarize all invoices filed for ' + esc(b.company) + '">' +
        '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px;">' +
          '<strong style="font-size:11.5px; color:var(--primary, #2563eb); line-height:1.25; overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical;">' + esc(b.company) + '</strong>' +
          '<span class="status-pill status-billable tabular" style="font-size:10.5px; flex-shrink:0;">' + b.total + '</span>' +
        '</div>' +
        '<div style="display:flex; gap:4px; flex-wrap:wrap; font-size:10px;">' +
          '<span class="status-pill status-in" style="font-size:9.5px; padding:1px 6px;">' + b.invoiced + ' Inv</span>' +
          (b.onHold ? '<span class="status-pill status-late" style="font-size:9.5px; padding:1px 6px;">' + b.onHold + ' Hold</span>' : '') +
          (b.flagged ? '<span class="status-pill status-break" style="font-size:9.5px; padding:1px 6px;">&#128681; ' + b.flagged + '</span>' : '') +
        '</div>' +
      '</button>';
    }).join('');
    var bizReportHtml = '<div data-ws-biz-report="1" style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:10px; padding:10px 12px; display:flex; flex-direction:column; gap:8px;">' +
      '<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; justify-content:space-between;">' +
        '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
          '<strong style="font-size:12.5px;">&#127970; Business Names Invoice Summary (' + allBusinesses.length + ' Businesses)</strong>' +
          '<span style="font-size:11px; color:var(--text-muted);">Click any business to summarize filed invoices</span>' +
        '</div>' +
        '<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">' +
          '<input id="ws-biz-search" class="input" type="search" value="' + esc(wsUi.bizSearch) + '" placeholder="Filter business names..." style="width:165px; padding:3px 8px; font-size:11.5px;" />' +
          (bizMatches.length > 12 ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-biz-toggle-all">' + (wsUi.bizShowAll ? 'Show Top 12' : 'Show All ' + bizMatches.length) + '</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-biz-toggle-collapse">' + (wsUi.bizCollapsed ? 'Expand' : 'Collapse') + '</button>' +
        '</div>' +
      '</div>' +
      (!wsUi.bizCollapsed
        ? '<div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(195px, 1fr)); gap:7px; max-height:210px; overflow-y:auto;">' +
            (bizCardsHtml || '<div style="font-size:11.5px; color:var(--text-muted); padding:4px;">No matching business names.</div>') +
          '</div>'
        : '') +
    '</div>';
    var uniqueDates = {};
    allInv.forEach(function (r) { if (r && r.date) uniqueDates[r.date] = true; });
    var dateOptions = Object.keys(uniqueDates).sort().reverse().map(function (d) {
      return '<option value="' + esc(d) + '"' + (wsUi.invDate === d ? ' selected' : '') + '>' + esc(d) + '</option>';
    }).join('');
    var invCanEdit = canEditLedger();
    var invPendingMap = getPendingCorrectionMap(state, 'invoicing');
    var limit = wsUi.invShowAll ? filtered.length : 50;
    var visibleRows = filtered.slice(0, limit);

    var tableRowsHtml = visibleRows.map(function (r) {
      var st = (!r.status || r.status === 'Completed') ? 'Invoiced' : r.status;
      var stCls = st === 'Invoiced' ? 'status-in' : (st.indexOf('Fees') !== -1 || st === 'On Hold' ? 'status-late' : 'status-break');
      var isRev = Boolean(r.needsReview || r.heldForJenReview);
      var pendReq = invPendingMap[r.id];
      var corrHistCnt = Array.isArray(r.correctionHistory) ? r.correctionHistory.length : 0;
      var flagsHtml = [];
      if (isRev) flagsHtml.push('<span class="status-pill status-late" style="font-size:10px; background:#fef3c7; color:#92400e; border-color:#f59e0b;">&#128681; Review</span>');
      if (r.feesInExt) flagsHtml.push('<span class="status-pill status-late" style="font-size:10px;">fees in ext</span>');
      if (r.heldForJenReview && !r.needsReview) flagsHtml.push('<span class="status-pill status-pto" style="font-size:10px;">Jen Review</span>');
      if (r.zohoPriceVerified) flagsHtml.push('<span class="status-pill status-in" style="font-size:10px;">Price ✓</span>');
      if (r.qboEmailsChecked) flagsHtml.push('<span class="status-pill status-billable" style="font-size:10px;">Email ✓</span>');
      if (corrHistCnt > 0) flagsHtml.push('<span class="status-pill status-billable" style="font-size:10px;" title="Edited ' + corrHistCnt + ' time(s)">✎ ' + corrHistCnt + '</span>');
      var statusCellHtml = invCanEdit
        ? '<select class="select ws-inv-row-status" data-inv-id="' + esc(r.id) + '" style="padding:3px 6px; font-size:11.5px; min-width:126px;">' +
            '<option value="Invoiced"' + (st === 'Invoiced' ? ' selected' : '') + '>Invoiced</option>' +
            '<option value="On Hold"' + (st === 'On Hold' ? ' selected' : '') + '>On Hold</option>' +
            '<option value="Fees in Ext — Needs Review"' + (st === 'Fees in Ext — Needs Review' ? ' selected' : '') + '>Fees in Ext — Needs Review</option>' +
            '<option value="Pending"' + (st === 'Pending' ? ' selected' : '') + '>Pending</option>' +
          '</select>' +
          '<div style="margin-top:2px;"><span class="status-pill ' + stCls + '" style="font-size:10px;">' + esc(st) + '</span></div>'
        : '<span class="status-pill ' + stCls + '" style="font-size:10.5px;">' + esc(st) + '</span>';
      var actionCellHtml = invCanEdit
        ? '<button type="button" class="btn btn-primary btn-xs" data-action="ws-ledger-edit" data-ledger-type="invoicing" data-record-id="' + esc(r.id) + '">✎ Edit</button>' +
          (pendReq ? '<button type="button" class="btn-ghost btn-xs" style="color:#b45309; font-weight:700;" data-action="ws-open-correction-queue" data-ledger-type="invoicing">⏳ Pending Req</button>' : '') +
          '<button type="button" class="btn ' + (isRev ? 'btn-primary' : 'btn-secondary') + ' btn-xs" data-action="ws-inv-toggle-review" data-inv-id="' + esc(r.id) + '" title="Flag important Job ID for review in Operations Hub & EOD report">' + (isRev ? '&#128681; Flagged' : '&#128681; Review') + '</button>' +
          '<button type="button" class="btn-ghost btn-xs danger-text" data-action="ws-inv-delete" data-inv-id="' + esc(r.id) + '">Remove</button>'
        : '<button type="button" class="btn ' + (pendReq ? 'btn-secondary' : 'btn-primary') + ' btn-xs" data-action="ws-ledger-request-edit" data-ledger-type="invoicing" data-record-id="' + esc(r.id) + '">' + (pendReq ? '⏳ Pending' : '📝 Request') + '</button>' +
          '<button type="button" class="btn ' + (isRev ? 'btn-primary' : 'btn-secondary') + ' btn-xs" data-action="ws-inv-toggle-review" data-inv-id="' + esc(r.id) + '" title="Flag important Job ID for review in Operations Hub & EOD report">' + (isRev ? '&#128681; Flagged' : '&#128681; Review') + '</button>';
      return '<tr' + (isRev ? ' style="background:rgba(245, 158, 11, 0.06);"' : '') + '>' +
        '<td class="tabular"><strong>' + esc(r.jobId || '—') + '</strong></td>' +
        '<td class="tabular">' + esc(r.date || '—') + '</td>' +
        '<td style="max-width:190px;"><button type="button" class="btn-ghost" data-action="open-business-summary" data-business="' + esc(r.company || 'Unspecified') + '" data-scope="ledger" style="padding:0; text-align:left; font-weight:700; color:var(--primary, #2563eb); text-decoration:underline; white-space:normal;" title="Click to summarize invoices filed for ' + esc(r.company || 'Unspecified') + '">' + esc(r.company || '—') + '</button><div style="font-size:10.5px; color:var(--text-muted);">' + esc(r.agentName || 'Jeneza Gallego') + '</div></td>' +
        '<td class="tabular">' + (r.qbInvoiceNumber ? '<strong>' + esc(r.qbInvoiceNumber) + '</strong>' : '<span style="color:var(--text-muted);">Pending</span>') + '</td>' +
        '<td>' + statusCellHtml + '</td>' +
        '<td><div style="display:flex; flex-wrap:wrap; gap:3px;">' + (flagsHtml.join('') || 'Standard') + '</div>' + (r.reviewNote ? '<div style="font-size:10.5px; color:#92400e; margin-top:2px;">Note: ' + esc(r.reviewNote) + '</div>' : '') + '</td>' +
        '<td class="tabular">' + (Number(r.handlingSec) > 0 ? formatMmSs(r.handlingSec) : '—') + '</td>' +
        '<td style="max-width:160px; font-size:11.5px;">' + esc(r.notes || '—') + '</td>' +
        '<td><div style="display:flex; flex-direction:column; gap:4px; align-items:flex-end;">' + actionCellHtml + '</div></td>' +
      '</tr>';
    }).join('');

    return '<div data-ws-ledger-scroll="1" style="padding:12px; display:flex; flex-direction:column; gap:10px; overflow-y:auto; flex:1 1 0; min-height:0;">' +
      '<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; justify-content:space-between;">' +
        '<strong style="font-size:13px;">Migrated Excel Invoicing Tracker (' + filtered.length + ' of ' + allInv.length + ')</strong>' +
        '<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">' +
          '<input id="ws-inv-search" class="input" type="search" value="' + esc(wsUi.invSearch) + '" placeholder="Search Job ID, QB #, Company..." style="width:170px; padding:4px 8px; font-size:12px;" />' +
          '<select id="ws-inv-filter-status" class="select" style="width:auto; padding:4px 7px; font-size:12px;">' +
            '<option value="All"' + (wsUi.invStatus === 'All' ? ' selected' : '') + '>All Statuses</option>' +
            '<option value="Invoiced"' + (wsUi.invStatus === 'Invoiced' ? ' selected' : '') + '>Invoiced</option>' +
            '<option value="On Hold"' + (wsUi.invStatus === 'On Hold' ? ' selected' : '') + '>On Hold</option>' +
            '<option value="Fees in Ext — Needs Review"' + (wsUi.invStatus === 'Fees in Ext — Needs Review' ? ' selected' : '') + '>Fees in Ext — Needs Review</option>' +
            '<option value="Pending"' + (wsUi.invStatus === 'Pending' ? ' selected' : '') + '>Pending</option>' +
          '</select>' +
          '<select id="ws-inv-filter-date" class="select" style="width:auto; padding:4px 7px; font-size:12px;"><option value="">All Dates</option>' + dateOptions + '</select>' +
          '<label class="checkbox-pill" style="font-size:11px;"><input id="ws-inv-filter-review" type="checkbox"' + (wsUi.invReviewOnly ? ' checked' : '') + ' /><span>&#128681; Review</span></label>' +
          '<label class="checkbox-pill" style="font-size:11px;"><input id="ws-inv-filter-fees" type="checkbox"' + (wsUi.invFeesOnly ? ' checked' : '') + ' /><span>Fees Ext</span></label>' +
          '<label class="btn btn-secondary btn-xs" style="cursor:pointer;">📥 Import CSV<input id="ws-inv-csv-file" type="file" accept=".csv,text/csv" style="display:none;" /></label>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-inv-export-csv">📤 CSV</button>' +
        '</div>' +
      '</div>' +
      renderCorrectionQueueBar(state, 'invoicing') +
      bizReportHtml +
      '<div class="table-wrap" style="flex:1 1 auto;">' +
        '<table>' +
          '<thead><tr><th>JOB ID</th><th>Date</th><th>Company</th><th>QB #</th><th>Status</th><th>Flags</th><th>AHT</th><th>Notes</th><th></th></tr></thead>' +
          '<tbody>' + (tableRowsHtml || '<tr><td colspan="9" class="empty-state">No rows match filter.</td></tr>') + '</tbody>' +
        '</table>' +
      '</div>' +
      (filtered.length > 50
        ? '<div style="display:flex; justify-content:space-between; align-items:center;">' +
            '<span style="font-size:11.5px; color:var(--text-muted);">Showing ' + visibleRows.length + ' of ' + filtered.length + '</span>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-inv-toggle-all">' + (wsUi.invShowAll ? 'Show Latest 50' : 'Show All ' + filtered.length) + '</button>' +
          '</div>'
        : '') +
    '</div>';
  }

  function parseArsCsvText(rawText) {
    var s = String(rawText || '').replace(/^\uFEFF/, '');
    var rows = [];
    var r = [];
    var cur = '';
    var inQ = false;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (inQ) {
        if (ch === '"') {
          if (s[i + 1] === '"') { cur += '"'; i++; }
          else inQ = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQ = true;
      } else if (ch === ',') {
        r.push(cur);
        cur = '';
      } else if (ch === '\n') {
        r.push(cur.replace(/\r$/, ''));
        rows.push(r);
        r = [];
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur || r.length) {
      r.push(cur.replace(/\r$/, ''));
      rows.push(r);
    }
    if (rows.length < 2) return [];
    var hdr = rows[0].map(function (h) { return String(h || '').trim(); });
    return rows.slice(1).filter(function (cols) {
      return cols.some(function (c) { return c && String(c).trim(); });
    }).map(function (cols) {
      var obj = {};
      hdr.forEach(function (h, idx) {
        if (h) obj[h] = cols[idx] !== undefined ? String(cols[idx]) : '';
      });
      return obj;
    });
  }

  function getFilteredFiOutboundQueue(state, emp) {
    var all = (state && Array.isArray(state.fiOutboundQueue)) ? state.fiOutboundQueue : [];
    var activeId = (emp && emp.id) || '';
    var cityF = String(wsUi.fiObCity || 'All').trim();
    var stF = String(wsUi.fiObStatus || 'Queued').trim();
    var q = String(wsUi.fiObSearch || '').trim().toLowerCase();

    return all.filter(function (j) {
      if (!j || !j.jobNumber) return false;
      if (Solari.Store && Solari.Store.isExcludedRiversideRow && Solari.Store.isExcludedRiversideRow(j)) return false;
      if (Number(j.completedAt) > 0 || Boolean(j.completedById)) return false;
      if (Solari.Store && Solari.Store.isCaliforniaAssignedCityRow && !Solari.Store.isCaliforniaAssignedCityRow(j.streetAddress, j.assignedCity)) {
        return false;
      }
      if (cityF && cityF !== 'All' && String(j.assignedCity || '').trim() !== cityF) return false;
      var calls = Number(j.numberOfCalls || 0);
      var st = String(j.queueStatus || 'Queued');
      if (stF === 'Queued') {
        if (calls > 0 || (st !== 'Queued' && st !== 'In Progress')) return false;
      } else if (stF === 'My Active') {
        if (!(st === 'In Progress' && j.claimedById === activeId)) return false;
      } else if (stF === 'Completed') {
        if (calls === 0 && (st === 'Queued' || st === 'In Progress')) return false;
      }
      if (q) {
        var hay = [j.jobNumber, j.homeowner, j.assignedCity, j.streetAddress, j.company, j.jobType, j.tagName, j.callNote].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function renderFiOutboundLedger(state, emp) {
    var all = (state.fiOutboundQueue || []).filter(function (j) {
      if (!j || !j.jobNumber) return false;
      if (Solari.Store && Solari.Store.isExcludedRiversideRow && Solari.Store.isExcludedRiversideRow(j)) return false;
      if (Number(j.completedAt) > 0 || Boolean(j.completedById)) return false;
      return !Solari.Store.isCaliforniaAssignedCityRow || Solari.Store.isCaliforniaAssignedCityRow(j.streetAddress, j.assignedCity);
    });
    var filtered = getFilteredFiOutboundQueue(state, emp);
    var visible = wsUi.fiObShowAll ? filtered : filtered.slice(0, 50);
    var rows = visible.map(function (j) {
      var calls = Number(j.numberOfCalls || 0);
      var st = String(j.queueStatus || 'Queued');
      var cls = st === 'Scheduled' ? 'status-in'
        : (st === 'In Progress' ? 'status-billable'
        : (st === 'Hold / Not Ready' ? 'status-late'
        : (st === 'Queued' ? 'status-out' : 'status-break')));
      var obCanEdit = canEditLedger();
      var obPendReq = getPendingCorrectionMap(state, 'ars-outbound')[j.id];
      var actBtn = st === 'In Progress'
        ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ob-claim" data-job-id="' + esc(j.id) + '">Open</button>'
        : (calls === 0 && st === 'Queued'
            ? '<button type="button" class="btn btn-primary btn-xs" data-action="ws-fi-ob-claim" data-job-id="' + esc(j.id) + '">Claim</button>'
            : '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ob-requeue" data-job-id="' + esc(j.id) + '">Requeue</button>');
      var corrBtn = obCanEdit
        ? '<button type="button" class="btn btn-primary btn-xs" data-action="ws-ledger-edit" data-ledger-type="ars-outbound" data-record-id="' + esc(j.id) + '">✎ Edit</button>'
        : ((calls > 0 || st !== 'Queued')
            ? '<button type="button" class="btn ' + (obPendReq ? 'btn-secondary' : 'btn-primary') + ' btn-xs" data-action="ws-ledger-request-edit" data-ledger-type="ars-outbound" data-record-id="' + esc(j.id) + '">' + (obPendReq ? '⏳ Pending' : '📝 Request') + '</button>'
            : '');
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(j.jobNumber) + '</strong>' + (j.cityType ? '<div class="muted" style="font-size:10.5px;">' + esc(j.cityType) + '</div>' : '') + '</td>' +
        '<td><strong>' + esc(j.assignedCity) + '</strong><div class="muted" style="font-size:10.5px; max-width:170px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">' + esc(j.streetAddress) + '</div></td>' +
        '<td>' + esc(j.homeowner || '—') + '<div class="muted" style="font-size:10.5px;">' + esc(j.company || '') + '</div></td>' +
        '<td>' + esc(j.jobType || '—') + '<div class="muted" style="font-size:10.5px;">Permit: ' + esc(j.permitStatus || '—') + (j.hersStatus ? (' · HERS: ' + esc(j.hersStatus)) : '') + '</div></td>' +
        '<td><span class="status-pill ' + cls + '" style="font-size:10.5px;">' + esc(st) + '</span><div class="muted tabular" style="font-size:10.5px;">Calls: ' + calls + (j.claimedByName ? (' · ' + esc(j.claimedByName)) : '') + '</div></td>' +
        '<td style="text-align:right; white-space:nowrap;"><div style="display:flex; gap:4px; justify-content:flex-end; flex-wrap:wrap;">' + actBtn + corrBtn + '</div></td>' +
      '</tr>';
    }).join('');
    return '<div data-ws-ledger-scroll="1" style="padding:12px; display:flex; flex-direction:column; gap:10px; overflow-y:auto; flex:1 1 auto;">' +
      renderCorrectionQueueBar(state, 'ars-outbound', emp) +
      '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">' +
        '<div><strong style="font-size:13px;">📞 CA Final Inspection Outbound Queue (' + filtered.length + ' shown / ' + all.length + ' CA total)</strong></div>' +
        '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ob-export-csv">Export CSV</button>' +
        '</div>' +
      '</div>' +
      '<div class="table-wrap" style="flex:1 1 auto;">' +
        '<table><thead><tr><th>Job #</th><th>Assigned City (CA)</th><th>Homeowner / Co.</th><th>Job Type / Status</th><th>Queue / Calls</th><th></th></tr></thead>' +
        '<tbody>' + (rows || '<tr><td colspan="6" class="empty-state">No California 0-call jobs match this filter.</td></tr>') + '</tbody></table>' +
      '</div>' +
      (filtered.length > 50
        ? '<div style="display:flex; justify-content:space-between; align-items:center;"><span class="muted" style="font-size:11.5px;">Showing ' + visible.length + ' of ' + filtered.length + '</span><button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ob-toggle-all">' + (wsUi.fiObShowAll ? 'Show First 50' : 'Show All ' + filtered.length) + '</button></div>'
        : '') +
    '</div>';
  }

  function getCombinedFiCodebook() {
    var baseCities = (Solari.Fi02Data && Array.isArray(Solari.Fi02Data.CITY_GUIDES)) ? Solari.Fi02Data.CITY_GUIDES : [];
    var baseContractors = (Solari.Fi02Data && Array.isArray(Solari.Fi02Data.CONTRACTOR_GUIDES)) ? Solari.Fi02Data.CONTRACTOR_GUIDES : [];
    var cfg = (Solari.Store && Solari.Store.getFiAirtableConfig) ? Solari.Store.getFiAirtableConfig() : { embedUrl: '', customCities: [], customContractors: [] };
    var live = wsUi.fiAtLiveData || null;
    var seenCities = {};
    var mergedCities = [];
    function pushCity(item, isLiveRec) {
      if (!item || !item.city) return;
      var k = String(item.city).trim().toLowerCase();
      if (!k || seenCities[k]) return;
      seenCities[k] = true;
      mergedCities.push(isLiveRec ? Object.assign({ isLive: true }, item) : item);
    }
    if (live && Array.isArray(live.cities)) {
      live.cities.forEach(function (c) { pushCity(c, true); });
    }
    (cfg.customCities || []).forEach(function (c) { pushCity(c, false); });
    baseCities.forEach(function (c) { pushCity(c, false); });

    var seenContractors = {};
    var mergedContractors = [];
    function pushContractor(item, isLiveRec) {
      if (!item || !item.contractor) return;
      var k = String(item.contractor).trim().toLowerCase();
      if (!k || seenContractors[k]) return;
      seenContractors[k] = true;
      mergedContractors.push(isLiveRec ? Object.assign({ isLive: true }, item) : item);
    }
    if (live && Array.isArray(live.contractors)) {
      live.contractors.forEach(function (ct) { pushContractor(ct, true); });
    }
    (cfg.customContractors || []).forEach(function (ct) { pushContractor(ct, false); });
    baseContractors.forEach(function (ct) { pushContractor(ct, false); });

    return {
      embedUrl: cfg.embedUrl || '',
      isLive: Boolean(live),
      syncedAt: wsUi.fiAtLiveSyncedAt || (live && live.syncedAt) || 0,
      cities: mergedCities,
      contractors: mergedContractors,
      portalLogins: (live && Array.isArray(live.portalLogins)) ? live.portalLogins : [],
      inspectors: (live && Array.isArray(live.inspectors)) ? live.inspectors : [],
      procedures: (live && Array.isArray(live.procedures)) ? live.procedures : [],
      maPortalEntries: (live && Array.isArray(live.maPortalEntries)) ? live.maPortalEntries : []
    };
  }

  function findMatchedCityFromAddress(addr, cities) {
    var q = String(addr || '').trim().toLowerCase();
    if (!q || !Array.isArray(cities)) return null;
    var stateHintMatch = q.match(/(?:^|[\s,])(ca|california|ma|massachusetts|tx|texas|fl|florida|nv|nevada|az|arizona|md|maryland|va|virginia|wa|washington|co|colorado|il|illinois|ct|connecticut|ok|oklahoma)\b/i);
    var stateHint = stateHintMatch ? String(stateHintMatch[1] || '').toUpperCase().slice(0, 2) : '';
    if (stateHint === 'CA' && q.indexOf('california') !== -1) stateHint = 'CA';
    var best = null;
    var bestScore = -1;
    for (var i = 0; i < cities.length; i++) {
      var c = cities[i];
      if (!c || !c.city) continue;
      var baseName = String(c.city).split(',')[0].replace(/\(.*?\)/g, '').trim().toLowerCase();
      if (!baseName || baseName.length < 4 || q.indexOf(baseName) === -1) continue;
      var score = baseName.length;
      var cState = String(c.state || '').trim().toUpperCase();
      var cityStrUp = String(c.city || '').toUpperCase();
      if (stateHint && (cState === stateHint || cityStrUp.indexOf(', ' + stateHint) !== -1)) {
        score += 100;
      }
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  function buildFiTemplateNotes(templateKey, vals, matchedCity) {
    var v = vals || {};
    var tpl = String(templateKey || 'phone-call');
    var nameVal = String(v.homeownerName || '').trim() || '[NAME]';
    var addrVal = String(v.address || '').trim() || '[ADDRESS]';
    var phoneVal = String(v.phoneNumber || '').trim() || '[PHONE NUMBER]';
    var emailVal = String(v.email || '').trim() || '[EMAIL ADDRESS]';
    var inspTypeUpper = String(v.inspectionType || 'Final').trim().toUpperCase();
    var schedDate = String(v.preferredDate || '').trim() || '[INSPECTION DATE SCHEDULED]';
    // Future date reminder comes from Follow-Up Due Date (never Backup Date, which is H/O 2nd availability)
    var futureDate = String(v.followUpDueDate || v.preferredDate || '').trim() || '[FOLLOW-UP DUE DATE]';
    var permRaw = String(v.permitStatus || 'On Hand (Ready)').trim();
    var permitConfText = /on hand/i.test(permRaw)
      ? 'H/O HAS PERMIT DOCS'
      : (/online pdf/i.test(permRaw)
          ? 'PERMIT DOCS SENT VIA EMAIL'
          : (/og physical/i.test(permRaw)
              ? 'OG PHYSICAL PERMIT REQUIRED'
              : (/needs mailing/i.test(permRaw)
                  ? 'WILL MAIL PERMIT DOCS'
                  : (/lost og|duplicate/i.test(permRaw)
                      ? 'LOST OG PERMIT - DUPLICATE NEEDED'
                      : (/expired|hold|unpaid/i.test(permRaw)
                          ? 'PERMIT EXPIRED/HOLD'
                          : (permRaw ? permRaw.toUpperCase() : 'H/O HAS PERMIT DOCS'))))));
    var chanRaw = String(v.schedulingChannel || 'Portal Scheduling').trim();
    var schedChannelText = /portal/i.test(chanRaw)
      ? 'VIA CITY PORTAL'
      : (/phone/i.test(chanRaw)
          ? 'VIA PHONE SCHEDULING'
          : (/email/i.test(chanRaw)
              ? 'VIA EMAIL'
              : (/voicemail/i.test(chanRaw)
                  ? 'VIA VOICEMAIL'
                  : (/text|sms/i.test(chanRaw)
                      ? 'VIA TEXT'
                      : (chanRaw ? ('VIA ' + chanRaw.toUpperCase()) : 'VIA CITY PORTAL')))));
    var ladderRaw = String(v.ladder || 'No Ladder Needed').trim();
    var ladderStatus = /no ladder/i.test(ladderRaw)
      ? 'NO LADDER NEEDED'
      : (/homeowner|h\/o/i.test(ladderRaw)
          ? 'H/O WILL PROVIDE LADDER'
          : (/contractor/i.test(ladderRaw)
              ? 'CONTRACTOR WILL PROVIDE LADDER'
              : (/ipermit/i.test(ladderRaw)
                  ? 'IPERMIT WILL PROVIDE LADDER'
                  : ladderRaw.toUpperCase())));
    var gateRaw = String(v.gateCode || '').trim();
    var confChoice = String(v.confirmationMethod || 'TEXT CONF - PHONE NUMBER').trim();
    var confText = confChoice === 'EMAIL CONF - EMAIL ADDRESS'
      ? ('EMAIL CONF - ' + emailVal)
      : ('TEXT CONF - ' + phoneVal);
    if (tpl === 'future-date') {
      var gateStatusFuture = gateRaw ? ('GATE CODE ' + gateRaw.toUpperCase()) : 'NO GATE CODE';
      return 'PER JOTFORM, HOMEOWNER (' + nameVal + ', ' + addrVal + ', ' + emailVal + ') WILL SCHEDULE THE INSPECTION FOR ' + (String(v.preferredDate || '').trim() || '[INSPECTION SCHEDULED DATE]') + ' WHEN DATE IS AVAILABLE. SET FUTURE DATE ' + futureDate + ', WILL SEND THE PERMIT VIA EMAIL (' + emailVal + '), ' + ladderStatus + ', ' + gateStatusFuture + ', ' + confText + '.';
    }
    var gateValPhone = gateRaw ? gateRaw.toUpperCase() : 'NONE';
    return 'PER PHONE CALL, (' + nameVal + ', ' + addrVal + ', ' + phoneVal + '), ' + permitConfText + ', SCHED ' + inspTypeUpper + ' INSPECTION ' + schedDate + ' (' + schedChannelText + '), ' + ladderStatus + ', GATE CODE ' + gateValPhone + ', WILL SEND CONF: ' + confText + '.';
  }

  function buildFiInspectionSummaryText(vals) {
    var v = vals || {};
    var srcRaw = String(v.jobSource || 'Phone Call').trim();
    var srcFormatted = srcRaw === 'Phone Call' ? 'Per Phone Call' : (srcRaw || 'Per Phone Call');
    var hoDetails = [String(v.homeownerName || '').trim(), String(v.address || '').trim(), String(v.phoneNumber || '').trim()].filter(Boolean).join(', ') || '—';
    var permRaw = String(v.permitStatus || '').trim();
    var permLabel = (/on hand|og physical/i.test(permRaw) ? 'H/O has permit'
      : (/online pdf/i.test(permRaw) ? 'Will email permit'
      : (/needs mailing/i.test(permRaw) ? 'Will mail permit' : (permRaw || 'H/O has permit'))));
    var ladderRaw = String(v.ladder || 'No Ladder Needed').trim();
    var ladderLabel = (/no ladder/i.test(ladderRaw) ? 'No ladder needed'
      : (/homeowner/i.test(ladderRaw) ? 'H/O will provide'
      : (/contractor|ipermit/i.test(ladderRaw) ? 'Contractor will provide' : ladderRaw)));
    var confChoice = String(v.confirmationMethod || '').trim();
    var confLabel = confChoice === 'EMAIL CONF - EMAIL ADDRESS'
      ? ('EMAIL CONF - ' + (String(v.email || '').trim() || 'Via Email'))
      : (confChoice === 'TEXT CONF - PHONE NUMBER'
          ? ('TEXT CONF - ' + (String(v.phoneNumber || '').trim() || 'Via Text'))
          : 'TEXT CONF - PHONE NUMBER');
    return [
      '1. Job Number: ' + (String(v.jobNumber || '').trim() || '—'),
      '2. Job Source: ' + srcFormatted,
      '3. Inspection Details (H/O): ' + hoDetails,
      '4. Inspection Type: ' + (String(v.inspectionType || 'Electrical').trim() || 'Electrical'),
      '5. Scheduling Channel: ' + (String(v.schedulingChannel || 'Portal Scheduling').trim() || 'Portal Scheduling'),
      '6. Permit Status: ' + permLabel,
      '7. Ladder Status: ' + ladderLabel,
      '8. Gate Code / Access Instructions: ' + (String(v.gateCode || '').trim() || 'N/A'),
      '9. Homeowner Confirmation: ' + confLabel
    ].join('\n');
  }

  function resetFiDrafts() {
    wsUi.fiEditingLogId = '';
    wsUi.fiSelectedTags = [];
    wsUi.fiTagSearch = '';
    wsUi.fiShowAllTags = false;
    wsUi.fiActiveSection = 'ho';
    wsUi.fiGuidebookAckKey = '';
    wsUi.fiGuidebookCollapsed = false;
    wsUi.fiDraftAddress = '';
    wsUi.fiDraftContractorCode = '';
    wsUi.fiContractorMatches = [];
    wsUi.fiContractorSearchError = '';
    wsUi.fiDraftPrefDate = '';
    wsUi.fiDraftBackupDate = '';
    wsUi.fiDraftFollowUpDate = '';
    wsUi.fiDraftConfirmation = 'TEXT CONF - PHONE NUMBER';
    wsUi.fiDraftLadder = 'No Ladder Needed';
    wsUi.fiDraftPermitStatus = 'On Hand (Ready)';
    wsUi.fiDraftDisposition = 'Final Scheduled';
    wsUi.fiDraftJobSource = 'Phone Call';
    wsUi.fiDraftInspectionType = 'Electrical';
    wsUi.fiDraftSchedulingChannel = 'Portal Scheduling';
    wsUi.fiDraftTemplateKey = 'phone-call';
    wsUi.fiDraftSummaryNotes = '';
    wsUi.fiSummaryNotesEdited = false;
    wsUi.fiLastInspectorSyncAt = 0;
    wsUi.fiLastSavedBanner = null;
  }

  function resetPaDrafts() {
    wsUi.paDraftJobId = '';
    wsUi.paDraftHomeowner = '';
    wsUi.paDraftScope = '';
    wsUi.paDraftStatus = 'Submitted';
    wsUi.paDraftNotes = '';
    wsUi.paLastSavedBanner = null;
    wsUi.paSiteImageUrl = '';
    wsUi.paSiteImageDataUrl = '';
    wsUi.paSiteImageMeta = null;
    wsUi.paSitePlanReady = false;
    wsUi.paSitePlanFileName = '';
    wsUi.paDraftJobType = 'changeout';
    wsUi.paDraftBuildingType = 'SFR';
    wsUi.paPropertyMapDataUrl = '';
    wsUi.paPropertyMapMeta = null;
    wsUi.paMapViewMode = 'aerial';
    wsUi.paSiteCoords = null;
    wsUi.paSiteFtPerPx = 0.35;
    wsUi.fiDraftAddress = '';
    wsUi.fiDraftContractorCode = '';
    wsUi.fiContractorMatches = [];
    wsUi.fiContractorSearchError = '';
  }

  function extractMatchingExcerpt(text, regex) {
    var raw = String(text || '').replace(/\s+/g, ' ').trim();
    if (!raw) return '';
    var parts = raw.split(/(?<=[.!?\n;])\s+|\s*[\r\n]+\s*/);
    for (var i = 0; i < parts.length; i++) {
      var seg = String(parts[i] || '').trim();
      if (seg && regex.test(seg)) {
        return seg.length > 200 ? (seg.slice(0, 197) + '…') : seg;
      }
    }
    var m = raw.match(regex);
    if (!m) return raw.slice(0, 180);
    var idx = m.index || 0;
    var start = Math.max(0, idx - 65);
    var end = Math.min(raw.length, idx + 125);
    return (start > 0 ? '…' : '') + raw.slice(start, end).trim() + (end < raw.length ? '…' : '');
  }

  function highlightGuidebookProseHtml(text) {
    var safe = esc(text || '');
    if (!safe) return '';
    var hlRe = /(\b(?:contractor(?:\s+tech)?\s+on[-\s]?site|tech(?:nician)?\s+on[-\s]?site|on[-\s]?site\s+(?:tech|contractor|required|needed)|must\s+be\s+present|meet\s+(?:the\s+)?inspector|split\s+system(?:s)?|mini[-\s]?split(?:s)?|heat\s+pump|contractor\s+ladder|ipermit[-\s]?provided\s+ladder|robert\s+magana|account\s+(?:on\s+)?hold|acct\s+on\s+hold|do\s+not\s+schedule|self[-\s]?cert(?:ification)?|never\s+say\s+ipermit|og\s+permit|original\s+permit|smoke\s+form|manometer|reassign\s+to\s+[a-z]+|1[-–]2\s+weeks?\s+advance|48\s*h(?:ours?)?\s+notice|7[- ]?day(?:s)?\s+advance)\b)/gi;
    return safe.replace(hlRe, '<mark class="fi-gb-mark">$1</mark>');
  }

  function buildFiGuidebookMatchKey(matchedCity, matchedContractors) {
    var cityKey = matchedCity ? String(matchedCity.city || '').trim().toLowerCase() : '';
    var ctKeys = (matchedContractors || []).slice(0, 3).map(function (c) {
      return String((c && (c.contractorCode || c.contractor)) || '').trim().toLowerCase();
    }).filter(Boolean).join('|');
    return cityKey + '::' + ctKeys;
  }

  function isMeaningfulFieldVal(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return false;
    return !/^(no|none|n\/a|na|not required|no tech|no ladder|standard|false|-|—)$/i.test(s);
  }

  function scanFiGuidebookAlerts(matchedCity, matchedContractors) {
    var alerts = [];
    var seenKeys = {};
    function pushAlert(obj) {
      if (!obj || !obj.title) return;
      var k = String(obj.category || '') + '::' + String(obj.source || '') + '::' + String(obj.excerpt || '').slice(0, 50).toLowerCase();
      if (seenKeys[k]) return;
      seenKeys[k] = true;
      alerts.push(obj);
    }

    var onsiteRe = /\b(contractor(?:\s+tech)?\s+on[-\s]?site|tech(?:nician)?\s+on[-\s]?site|on[-\s]?site\s+(?:tech|technician|contractor|required|needed|only)|someone\s+on[-\s]?site|must\s+be\s+(?:on[-\s]?site|present)|meet\s+(?:the\s+)?inspector|require[sd]?\s+(?:a\s+)?(?:contractor|tech(?:nician)?)\s+(?:on[-\s]?site|present)|contractor\s+must\s+attend|tech\s+required)\b/i;
    var equipRe = /\b(split\s+system(?:s)?|mini[-\s]?split(?:s)?|heat\s+pump|package\s+unit|attic\s+(?:access|furnace|unit)|roof\s+access|water\s+heater|repipe|mobile\s+home|hcd\b|hers\s+(?:test|verification|cert)|smoke\s+form|manometer|palm\s+desert\s+virtual|combination\s+inspection)\b/i;
    var ladderRe = /\b(ladder|attic\s+access|robert\s+magana|book\s+ladder|provide\s+ladder|max\s+\d+\s+ladders?)\b/i;
    var holdRe = /\b(account\s+(?:on\s+)?hold|acct\s+on\s+hold|account\s+blocked|do\s+not\s+schedule|self[-\s]?cert(?:ification)?|never\s+say\s+["']?ipermit|reassign\s+to\b|email\s+robert\s+magana|vicki\s+hidalgo|christian\s+christobal|jess\s+and\s+jose|karen\s+brown)\b/i;
    var ogDocsRe = /\b(og\s+permit|original\s+permit|physical\s+(?:original|permit)|signed\s+.*smoke\s+form|otc\s+permit|hard\s+copy\s+permit|must\s+be\s+on\s+hand)\b/i;
    var noticeRe = /\b(\d+\s*[-–]?\s*\d*\s*(?:week|day|hour|hr)s?\s+(?:advance|notice|prior)|advance\s+notice|cut\s*off|onsite\s+days?|only\s+(?:mon|tue|wed|thu|fri))\b/i;

    var allProseForAi = [];

    function scanSource(sourceLabel, sourceType, fields) {
      var joined = fields.map(function (f) { return f.val ? (f.label + ': ' + f.val) : ''; }).filter(Boolean).join('\n');
      if (joined) allProseForAi.push('[' + sourceLabel + ']\n' + joined);

      fields.forEach(function (f) {
        var val = String(f.val || '').trim();
        if (!val) return;
        // Direct structured Onsite fields
        if (f.isOnsiteField && isMeaningfulFieldVal(val)) {
          pushAlert({
            id: 'gb-onsite-' + sourceType,
            category: 'onsite',
            severity: 'critical',
            source: sourceLabel,
            title: 'Contractor / Tech On-Site Rule',
            excerpt: f.label + ': ' + val,
            quickAction: 'apply-onsite'
          });
        } else if (onsiteRe.test(val)) {
          var isSplitRelated = /split\s+system|mini[-\s]?split/i.test(val);
          pushAlert({
            id: 'gb-onsite-txt-' + sourceType + '-' + f.label,
            category: 'onsite',
            severity: 'critical',
            source: sourceLabel,
            title: isSplitRelated ? 'Split System — Contractor On-Site Required' : 'Contractor / Tech On-Site Mentioned',
            excerpt: extractMatchingExcerpt(val, onsiteRe),
            quickAction: 'apply-onsite'
          });
        }

        if (holdRe.test(val)) {
          pushAlert({
            id: 'gb-hold-' + sourceType + '-' + f.label,
            category: 'hold_block',
            severity: 'critical',
            source: sourceLabel,
            title: 'Special Routing / Hold Rule',
            excerpt: extractMatchingExcerpt(val, holdRe),
            quickAction: ''
          });
        }

        if (f.isLadderField && isMeaningfulFieldVal(val) && !/no\s+ladder\s+needed/i.test(val)) {
          var isIpermitLad = /ipermit|robert\s+magana/i.test(val);
          pushAlert({
            id: 'gb-ladder-' + sourceType,
            category: 'ladder',
            severity: 'warn',
            source: sourceLabel,
            title: isIpermitLad ? 'iPermit-Provided Ladder (Confirm w/ Robert Magana)' : 'Ladder Requirement Detected',
            excerpt: f.label + ': ' + val,
            quickAction: isIpermitLad ? 'apply-ipermit-ladder' : 'apply-ladder'
          });
        } else if (!f.isLadderField && ladderRe.test(val) && !/no\s+ladder/i.test(val)) {
          var isIpermitLad2 = /ipermit.*ladder|robert\s+magana/i.test(val);
          pushAlert({
            id: 'gb-ladder-txt-' + sourceType + '-' + f.label,
            category: 'ladder',
            severity: 'warn',
            source: sourceLabel,
            title: isIpermitLad2 ? 'iPermit-Provided Ladder Rule' : 'Ladder Rule in Guidebook',
            excerpt: extractMatchingExcerpt(val, ladderRe),
            quickAction: isIpermitLad2 ? 'apply-ipermit-ladder' : 'apply-ladder'
          });
        }

        if (equipRe.test(val) && !onsiteRe.test(val)) {
          pushAlert({
            id: 'gb-equip-' + sourceType + '-' + f.label,
            category: 'equipment',
            severity: 'warn',
            source: sourceLabel,
            title: 'Equipment / Trade Condition',
            excerpt: extractMatchingExcerpt(val, equipRe),
            quickAction: /split\s+system|mini[-\s]?split/i.test(val) ? 'apply-onsite' : ''
          });
        }

        if ((f.isOgField && isMeaningfulFieldVal(val)) || ogDocsRe.test(val)) {
          pushAlert({
            id: 'gb-og-' + sourceType + '-' + f.label,
            category: 'docs_og',
            severity: 'warn',
            source: sourceLabel,
            title: 'Permit / Document Readiness Rule',
            excerpt: f.isOgField ? (f.label + ': ' + val) : extractMatchingExcerpt(val, ogDocsRe),
            quickAction: ''
          });
        }

        if ((f.isNoticeField && isMeaningfulFieldVal(val)) || noticeRe.test(val)) {
          pushAlert({
            id: 'gb-notice-' + sourceType + '-' + f.label,
            category: 'advance_notice',
            severity: 'info',
            source: sourceLabel,
            title: 'Advance Notice / Scheduling Window',
            excerpt: f.isNoticeField ? (f.label + ': ' + val) : extractMatchingExcerpt(val, noticeRe),
            quickAction: ''
          });
        }
      });
    }

    (matchedContractors || []).slice(0, 3).forEach(function (ct) {
      if (!ct) return;
      var label = 'Contractor Guide' + (ct.contractor ? (' · ' + ct.contractor) : '');
      scanSource(label, 'contractor', [
        { label: 'Hot Tip', val: ct.hotTip },
        { label: 'Onsite Availability', val: ct.onsiteAvailability, isOnsiteField: true },
        { label: 'Onsite Days', val: ct.onsiteDays, isOnsiteField: true },
        { label: 'Provide Ladder', val: ct.provideLadder, isLadderField: true },
        { label: 'Ladder Availability', val: ct.ladderAvailability, isLadderField: true },
        { label: 'Advance Notice', val: ct.advanceNotice, isNoticeField: true },
        { label: 'Contractor Rule', val: ct.rule },
        { label: 'Contractor Notes', val: ct.notes },
        { label: 'Follow-Up Notes', val: ct.followUpNotes },
        { label: 'Who Can Schedule', val: ct.whoCanSchedule }
      ]);
    });

    if (matchedCity) {
      var cLabel = 'City Guide' + (matchedCity.city ? (' · ' + matchedCity.city) : '');
      scanSource(cLabel, 'city', [
        { label: 'Must Do', val: matchedCity.mustDo },
        { label: 'Contractor Onsite', val: matchedCity.contractorOnsite || (matchedCity.contractorOnsiteRequired ? 'Required' : ''), isOnsiteField: true },
        { label: 'Contractor Step', val: matchedCity.contractorStep },
        { label: 'City Step', val: matchedCity.cityStep },
        { label: 'Ladder Rule', val: matchedCity.ladderRule, isLadderField: true },
        { label: 'OG Permit', val: matchedCity.ogRequired, isOgField: true },
        { label: 'Required Docs', val: matchedCity.requiredDocs },
        { label: 'Cutoff', val: matchedCity.cutoff, isNoticeField: true },
        { label: 'How to Schedule', val: matchedCity.howToSchedule },
        { label: 'City Notes', val: matchedCity.notes }
      ]);
    }

    var matchKey = buildFiGuidebookMatchKey(matchedCity, matchedContractors);
    var combinedProse = allProseForAi.join('\n\n');
    var aiEntry = (matchKey && wsUi.fiGuidebookAiCache && wsUi.fiGuidebookAiCache[matchKey]) || null;
    if (aiEntry && Array.isArray(aiEntry.alerts)) {
      aiEntry.alerts.forEach(function (a, idx) {
        if (!a || !a.requiredAction) return;
        var cat = String(a.category || 'ai_rule');
        var qAct = cat === 'onsite' ? 'apply-onsite' : (cat === 'ladder' ? 'apply-ladder' : '');
        pushAlert({
          id: 'gb-ai-' + idx,
          category: cat,
          severity: a.severity === 'critical' ? 'critical' : (a.severity === 'info' ? 'info' : 'warn'),
          source: '✨ AI Smart-Read',
          title: String(a.triggerCondition || a.title || 'Conditional Guidebook Rule'),
          excerpt: String(a.requiredAction || '') + (a.excerpt ? (' — "' + String(a.excerpt) + '"') : ''),
          quickAction: qAct,
          isAi: true
        });
      });
    }

    // Sort critical first, then warn, then info
    var sevOrder = { critical: 0, warn: 1, info: 2 };
    alerts.sort(function (a, b) { return (sevOrder[a.severity] || 2) - (sevOrder[b.severity] || 2); });

    return {
      matchKey: matchKey,
      alerts: alerts,
      criticalCount: alerts.filter(function (a) { return a.severity === 'critical'; }).length,
      warnCount: alerts.filter(function (a) { return a.severity === 'warn'; }).length,
      hasOnsiteAlert: alerts.some(function (a) { return a.category === 'onsite'; }),
      hasLadderAlert: alerts.some(function (a) { return a.category === 'ladder'; }),
      acked: Boolean(matchKey && wsUi.fiGuidebookAckKey === matchKey),
      combinedProse: combinedProse,
      aiVerified: Boolean(aiEntry && aiEntry.usedGemini),
      aiLoading: Boolean(matchKey && wsUi.fiGuidebookAiLoadingKey === matchKey),
      needsAiScan: Boolean(matchKey && combinedProse.length >= 120 && !aiEntry && wsUi.fiGuidebookAiLoadingKey !== matchKey)
    };
  }

  function getActiveFiGuidebookScan() {
    var cb = getCombinedFiCodebook();
    var matchedCity = findMatchedCityFromAddress(wsUi.fiDraftAddress, cb.cities);
    var contractorCodeVal = String(wsUi.fiDraftContractorCode || '').trim();
    var matchedContractors = contractorCodeVal ? findMatchedContractorsByCode(contractorCodeVal, cb.contractors) : [];
    return scanFiGuidebookAlerts(matchedCity, matchedContractors);
  }

  function buildFiComplianceSignals(todayPtKey) {
    var msgs = [];
    var ptKey = /^\d{4}-\d{2}-\d{2}$/.test(String(todayPtKey || ''))
      ? String(todayPtKey)
      : (Solari.Time && Solari.Time.getDateKeyInZone ? Solari.Time.getDateKeyInZone(Solari.Time.now(), 'America/Los_Angeles') : '');
    var pref = String(wsUi.fiDraftPrefDate || '').trim();
    if (pref && ptKey && /^\d{4}-\d{2}-\d{2}$/.test(ptKey)) {
      var min7 = Solari.Time && Solari.Time.shiftDateKey ? Solari.Time.shiftDateKey(ptKey, 7) : '';
      if (min7 && pref < min7) {
        msgs.push({ level: 'warn', text: '1-Week Advance Rule: Preferred date (' + pref + ') is under 7 days from today (' + ptKey + '). Earliest +7d date is ' + min7 + '.' });
      }
    }
    if (String(wsUi.fiDraftLadder || '').indexOf('iPermit-Provided') !== -1) {
      msgs.push({ level: 'warn', text: 'iPermit Ladder Rule: Email Robert Magana FIRST to confirm availability before offering dates to homeowner.' });
    }
    var pSt = String(wsUi.fiDraftPermitStatus || '');
    if (pSt.indexOf('Lost') !== -1 || pSt.indexOf('Expired') !== -1) {
      msgs.push({ level: 'critical', text: 'Permit Escalation: Request Duplicate via Inspections Dept (CC John Nethercut) or Dulce via Helio (OOS) + add 2-Week Follow-Up tag.' });
    } else if (pSt.indexOf('OG Physical') !== -1 || pSt.indexOf('Mailing') !== -1) {
      msgs.push({ level: 'warn', text: 'OG Permit Rule: Verify physical Original Permit is on hand before booking (allow 4-6 wks mailing internally — never quote to H/O).' });
    }
    var cb = getCombinedFiCodebook();
    var matchedCity = findMatchedCityFromAddress(wsUi.fiDraftAddress, cb.cities);
    if (matchedCity && matchedCity.vpnRequired) {
      msgs.push({ level: 'info', text: 'Out-of-State Portal (' + matchedCity.city + '): Ensure US WireGuard VPN is connected before launching city portal.' });
    }
    var disp = String(wsUi.fiDraftDisposition || '');
    var dispObj = (Solari.Fi02Data && Array.isArray(Solari.Fi02Data.FI_DISPOSITIONS))
      ? Solari.Fi02Data.FI_DISPOSITIONS.find(function (d) { return d && d.value === disp; })
      : null;
    var fuTags = (wsUi.fiSelectedTags || []).filter(function (t) {
      return /f\/u|follow|future date|callback|hers|ladder|og|pending|hold|priority|waiting|unresponsive|check|need/i.test(String(t));
    });
    if ((dispObj && dispObj.triggersFollowUp) || fuTags.length > 0) {
      var isFuture = disp === 'Future Date' || fuTags.some(function (t) { return /future date/i.test(String(t)); });
      var fuHint = isFuture
        ? ('Future Date Reminder will fire from Follow-Up Due Date' + (wsUi.fiDraftFollowUpDate ? (' (' + wsUi.fiDraftFollowUpDate + ')') : ' — set Follow-Up Due Date'))
        : ('Follow-Up Alert WILL trigger for this job (' + [dispObj && dispObj.triggersFollowUp ? disp : ''].concat(fuTags).filter(Boolean).join(' · ') + ').');
      msgs.push({ level: 'alert', text: '🔔 ' + fuHint });
    }
    return { matchedCity: matchedCity, items: msgs };
  }

  function renderFiAirtablePane(state, emp, portals) {
    var cb = getCombinedFiCodebook();
    var canAdmin = Boolean(Solari.Store && (Solari.Store.isSupervisorOrUp() || Solari.Store.hasPermission('manage_integrations')));
    var curTab = wsUi.fiCodebookTab || 'search';
    var q = String(wsUi.fiCodebookSearch || '').trim().toLowerCase();
    var flt = wsUi.fiCodebookFilter || 'all';
    var stFlt = wsUi.fiAtStateFilter || 'all';
    var matchedFromAddr = findMatchedCityFromAddress(wsUi.fiDraftAddress, cb.cities);
    var contractorCodeVal = String(wsUi.fiDraftContractorCode || '').trim();
    var codeMatchedContractors = contractorCodeVal ? findMatchedContractorsByCode(contractorCodeVal, cb.contractors) : [];

    var stateSet = {};
    cb.cities.forEach(function (c) {
      var st = String((c && c.state) || '').trim();
      if (st) stateSet[st] = true;
    });
    var stateOpts = Object.keys(stateSet).sort().map(function (st) {
      return '<option value="' + esc(st) + '"' + (stFlt === st ? ' selected' : '') + '>' + esc(st) + '</option>';
    }).join('');

    var filteredCities = cb.cities.filter(function (c) {
      if (!c) return false;
      if (flt === 'contractors') return false;
      if (flt === 'ca' && c.outOfState) return false;
      if (flt === 'oos' && !c.outOfState) return false;
      if (stFlt !== 'all' && String(c.state || '').trim() !== stFlt) return false;
      if (q) {
        var hay = [
          c.city, c.state, c.county, c.channel, c.scheduleBy, c.mustDo, c.cityStep,
          c.contractorStep, c.requiredDocs, c.notes, c.ladderRule, c.timeframeInstructions,
          c.timeframe, c.phone, c.contact, c.howToSchedule, c.cutoff, c.hours, c.bsOffice
        ].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var qNorm = q.replace(/[^a-z0-9]/g, '');
    var qStrippedRaw = q.replace(/^[a-z]{1,4}[-\s_]+/i, '').replace(/[^a-z0-9]/g, '');
    var qStripped = qStrippedRaw.length >= 3 ? qStrippedRaw : '';

    var filteredContractors = cb.contractors.filter(function (ct) {
      if (!ct) return false;
      if (flt === 'ca' || flt === 'oos') return false;
      if (q) {
        var hay = [
          ct.contractor, ct.contractorCode, (ct.contractorCodes || []).join(' '), ct.rule, ct.hotTip, ct.provideLadder, ct.notes,
          ct.followUpNotes, ct.state, ct.contactBy, ct.whoCanSchedule, ct.owner, ct.backup, ct.correctionContacts
        ].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) {
          var hayNorm = hay.replace(/[^a-z0-9]/g, '');
          var normMatch = Boolean((qNorm && hayNorm.indexOf(qNorm) !== -1) || (qStripped && hayNorm.indexOf(qStripped) !== -1));
          if (!normMatch) return false;
        }
      }
      return true;
    });

    function kvCell(label, val, isCode) {
      var str = String(val == null ? '' : val).trim();
      if (!str) return '';
      return '<div class="fi-kv-item">' +
        '<div class="fi-kv-label">' + esc(label) + '</div>' +
        '<div class="fi-kv-val">' + (isCode ? ('<code>' + esc(str) + '</code>') : esc(str)) + '</div>' +
      '</div>';
    }

    var portalToolsInlineHtml = (Array.isArray(portals) ? portals : []).map(function (p) {
      return '<a href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs" title="' + esc(p.note || p.label) + '">↗ ' + esc(p.shortLabel || p.label) + '</a>';
    }).join('');

    function cityCardHtml(c, isHighlight) {
      var chBadge = c.vpnRequired ? 'status-late' : (c.channel === 'portal' ? 'status-in' : 'status-break');
      var schedLabel = c.scheduleBy || c.channel || 'portal';
      var windowTxt = c.timeframeInstructions || c.timeframe || '';
      var portalHref = c.portalUrl || '';
      var mustDoTxt = c.mustDo || '';
      var airtableRecLink = c.recordUrl || 'https://airtable.com/app2IR5bEsg3r9FHh/tblv0k58UhysHhnBa/viwJEuf1f8UnMMFKn';
      var guideCacheMap = (state && state.fiArsOutbound && state.fiArsOutbound.geminiPortalGuideCache) || {};
      var cCityRaw = String(c.city || '');
      var cBaseCity = cCityRaw.split(',')[0].replace(/\(.*?\)/g, '').trim();
      var cGuideKey = (Solari.Store && Solari.Store.normalizePortalGuideKey)
        ? Solari.Store.normalizePortalGuideKey(cCityRaw, c.state || '')
        : cCityRaw.trim().toLowerCase();
      var cBaseKey = cBaseCity.toLowerCase();
      var cachedCityGuide = guideCacheMap[cGuideKey] || guideCacheMap[cBaseKey] || null;
      if (!cachedCityGuide && cBaseKey) {
        var foundGk = Object.keys(guideCacheMap).find(function (k) { return k === cBaseKey || k.indexOf(cBaseKey + ',') === 0; });
        if (foundGk) cachedCityGuide = guideCacheMap[foundGk];
      }
      var transientCityGuide = (wsUi.fiGeminiTransientGuides && (wsUi.fiGeminiTransientGuides[cGuideKey] || wsUi.fiGeminiTransientGuides[cBaseKey])) || null;
      var activeCityGuide = transientCityGuide || cachedCityGuide || null;
      var isGemLoading = Boolean(wsUi.fiGeminiLoadingKey && (wsUi.fiGeminiLoadingKey === cGuideKey || wsUi.fiGeminiLoadingKey === cBaseKey));
      var isGemOpen = Boolean(wsUi.fiGeminiOpenKeys && (wsUi.fiGeminiOpenKeys[cGuideKey] || wsUi.fiGeminiOpenKeys[cBaseKey]));
      var showCityGemini = Boolean(isGemLoading || isGemOpen || (isHighlight && cachedCityGuide && cachedCityGuide.verified));
      var cityGeminiHtml = '';
      if (showCityGemini) {
        var gemBodyHtml = '';
        if (isGemLoading) {
          gemBodyHtml = '<div class="ars-gemini-loading">✨ Gemini is building step-by-step scheduling instructions for ' + esc(cCityRaw) + '…</div>';
        } else if (activeCityGuide && Array.isArray(activeCityGuide.steps) && activeCityGuide.steps.length) {
          gemBodyHtml =
            '<div class="ars-gemini-body">' +
              '<div class="ars-gemini-meta">' +
                '<div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">' +
                  '<span class="ars-mini-badge is-indigo">' + esc(activeCityGuide.source || (activeCityGuide.usedGemini ? '✨ Gemini AI + Airtable Guidebook' : 'Blue Book Playbook')) + '</span>' +
                  (activeCityGuide.verified
                    ? '<span class="ars-mini-badge is-green">✓ Team Verified' + (activeCityGuide.verifiedBy ? (' · ' + esc(activeCityGuide.verifiedBy)) : '') + '</span>'
                    : '<button type="button" class="btn btn-emerald btn-xs" data-action="ws-fi-gemini-verify" data-jur-key="' + esc(cGuideKey) + '">✓ Verify &amp; Save Path for Team</button>') +
                '</div>' +
                '<div style="display:flex; gap:4px; align-items:center;">' +
                  '<button type="button" class="btn btn-ghost btn-xs" data-action="ws-fi-ask-gemini" data-city="' + esc(cCityRaw) + '" data-jur-key="' + esc(cGuideKey) + '" title="Regenerate steps with Gemini">↻</button>' +
                  '<button type="button" class="btn btn-ghost btn-xs" data-action="ws-fi-gemini-close" data-jur-key="' + esc(cGuideKey) + '" title="Hide scheduling steps">×</button>' +
                '</div>' +
              '</div>' +
              '<ol class="ars-gemini-steps">' +
                activeCityGuide.steps.map(function (st) { return '<li>' + esc(st) + '</li>'; }).join('') +
              '</ol>' +
              (Array.isArray(activeCityGuide.searchTips) && activeCityGuide.searchTips.length
                ? '<div class="ars-gemini-tips"><strong>Troubleshooting Fallbacks:</strong><ul>' +
                    activeCityGuide.searchTips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') +
                  '</ul></div>'
                : '') +
              (Array.isArray(activeCityGuide.caveats) && activeCityGuide.caveats.length
                ? '<div class="ars-gemini-caveats">' +
                    activeCityGuide.caveats.map(function (cv) { return '<div>⚠ ' + esc(cv) + '</div>'; }).join('') +
                  '</div>'
                : '') +
            '</div>';
        }
        if (gemBodyHtml) {
          cityGeminiHtml = '<div style="margin-top:8px; padding:9px 10px; border:1px solid var(--border); border-left:3px solid #6366f1; border-radius:8px; background:var(--surface);">' +
            gemBodyHtml +
          '</div>';
        }
      }
      var kvHtml = [
        kvCell('Phone / IVR', c.phone ? (c.phone + (c.ivrCode ? (' (IVR: ' + c.ivrCode + ')') : '')) : '', true),
        kvCell('Request Cut Off', c.cutoff),
        kvCell('Inspection Hours', c.hours),
        kvCell('Timeframe', windowTxt),
        kvCell('Contractor Onsite', c.contractorOnsite),
        kvCell('OG Permit / Plans', c.ogRequired),
        kvCell('Required Docs', c.requiredDocs),
        kvCell('Ladder Rule', c.ladderRule),
        kvCell('B&S Main Office', c.bsOffice),
        kvCell('Permit Valid For', c.permitValidFor)
      ].filter(Boolean).join('');

      var cardHtml = '<div class="fi-cb-card' + (isHighlight ? ' is-matched' : '') + '">' +
        '<div class="fi-cb-card-head">' +
          '<div class="fi-cb-card-title-group">' +
            (isHighlight ? '<span class="status-pill status-in" style="font-size:10px;">AUTO-MATCH</span>' : '') +
            '<strong style="font-size:13.5px;">' + esc(c.city) + '</strong>' +
            (c.county ? '<span class="muted" style="font-size:11.5px;">' + esc(c.county) + ' County</span>' : '') +
            '<span class="status-pill ' + chBadge + '" style="font-size:10px;">' + esc(schedLabel) + '</span>' +
            (c.vpnRequired ? '<span class="status-pill status-late" style="font-size:10px;">🔒 US VPN Required</span>' : '') +
            (c.isLive ? '<span class="fi-readonly-badge">Airtable RO</span>' : '') +
            (c.advanceLimitDays ? '<span class="status-pill status-out tabular" style="font-size:10px;">Notice: ' + c.advanceLimitDays + 'd</span>' : '') +
          '</div>' +
          '<div class="fi-cb-card-actions">' +
            '<a href="' + esc(airtableRecLink) + '" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-xs" title="Open record in Airtable (Read-Only)">↗ Airtable</a>' +
            (portalHref ? '<a href="' + esc(portalHref) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">↗ Portal</a>' : '') +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ask-gemini" data-city="' + esc(cCityRaw) + '" data-jur-key="' + esc(cGuideKey) + '"' + (isGemLoading ? ' disabled' : '') + ' title="Get step-by-step Gemini scheduling instructions (shared with ARS Outbound)">' + (isGemLoading ? '✨ Loading…' : (cachedCityGuide && cachedCityGuide.verified ? '✨ Steps ✓' : '✨ How to Schedule')) + '</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-cb-apply" data-city="' + esc(c.city) + '" data-vpn="' + (c.vpnRequired ? '1' : '0') + '" data-portal="' + esc(portalHref) + '">Apply Rules</button>' +
          '</div>' +
        '</div>' +
        (mustDoTxt ? '<div class="fi-cb-mustdo"><strong>MUST DO:</strong> ' + highlightGuidebookProseHtml(mustDoTxt) + '</div>' : '') +
        (c.cityStep ? '<div class="fi-cb-substep"><strong>City Step:</strong> ' + highlightGuidebookProseHtml(c.cityStep) + '</div>' : '') +
        (c.contractorStep ? '<div class="fi-cb-substep"><strong>Contractor Step:</strong> ' + highlightGuidebookProseHtml(c.contractorStep) + '</div>' : '') +
        (kvHtml ? '<div class="fi-kv-grid">' + kvHtml + '</div>' : '') +
        (c.contact && c.contact !== c.phone ? '<div class="fi-cb-prose"><strong>Contact / Link:</strong> ' + esc(c.contact) + '</div>' : '') +
        (c.howToSchedule ? '<div class="fi-cb-prose"><strong>How to Schedule:</strong> ' + highlightGuidebookProseHtml(c.howToSchedule) + '</div>' : '') +
        (c.notes ? '<div class="fi-cb-prose"><strong>Notes:</strong> ' + highlightGuidebookProseHtml(c.notes) + '</div>' : '') +
        ((c.loginRef || c.loginCreds) ? '<div class="fi-cb-prose muted"><strong>Login Info:</strong> ' + esc([c.loginRef, c.loginCreds].filter(Boolean).join(' · ')) + '</div>' : '') +
        cityGeminiHtml +
      '</div>';

      if (isHighlight) {
        var baseMatch = String(c.city || '').split(',')[0].replace(/\(.*?\)/g, '').trim().toLowerCase();
        var matchingLogins = (cb.portalLogins || []).concat(cb.maPortalEntries || []).filter(function (lg) {
          return lg && baseMatch && String(lg.city || '').toLowerCase().indexOf(baseMatch) !== -1;
        }).slice(0, 3);
        var matchingInsp = (cb.inspectors || []).filter(function (ins) {
          return ins && baseMatch && String(ins.city || '').toLowerCase().indexOf(baseMatch) !== -1;
        }).slice(0, 2);
        if (matchingLogins.length || matchingInsp.length) {
          cardHtml += '<div class="fi-login-row">' +
            matchingLogins.map(function (lg) {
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
            matchingInsp.map(function (ins) {
              return '<div style="font-size:12px; color:var(--text-secondary);">👷 Inspector: <strong>' + esc(ins.name) + '</strong>' +
                (ins.phone ? (' · <code>' + esc(ins.phone) + '</code>') : '') +
                (ins.email ? (' · ' + esc(ins.email)) : '') +
              '</div>';
            }).join('') +
          '</div>';
        }
      }
      return cardHtml;
    }

    function contractorCardHtml(ct, isCodeHighlight) {
      var summary = ct.rule || '';
      var atLink = ct.recordUrl || 'https://airtable.com/app2IR5bEsg3r9FHh/tbleB7x3CGKbV9wNc/viwD9IFEpRFr7Zcbr';
      var kvHtml = [
        kvCell('Provide Ladder', ct.provideLadder),
        kvCell('# Ladders / Day', ct.laddersPerDay),
        kvCell('Ladder Availability', ct.ladderAvailability),
        kvCell('Onsite Availability', ct.onsiteAvailability),
        kvCell('Onsite Days', ct.onsiteDays),
        kvCell('Advance Notice', ct.advanceNotice),
        kvCell('Contact By', ct.contactBy),
        kvCell('Who Can Schedule', ct.whoCanSchedule),
        kvCell('Correction Contacts', ct.correctionContacts),
        kvCell('Account Owner / Backup', [ct.owner, ct.backup ? ('Backup: ' + ct.backup) : ''].filter(Boolean).join(' · '))
      ].filter(Boolean).join('');

      return '<div class="fi-cb-card' + (isCodeHighlight ? ' fi-contractor-hero' : '') + '">' +
        '<div class="fi-cb-card-head">' +
          '<div class="fi-cb-card-title-group">' +
            (isCodeHighlight ? '<span class="status-pill status-in" style="font-size:10px;">CONTRACTOR MATCH</span>' : '') +
            '<strong style="font-size:13.5px;">' + esc(ct.contractor) + '</strong>' +
            (ct.contractorCode ? '<span class="status-pill status-billable tabular" style="font-size:10px;">Code: ' + esc(ct.contractorCode) + '</span>' : '') +
            (ct.state ? '<span class="status-pill status-out" style="font-size:10px;">' + esc(ct.state) + '</span>' : '') +
          '</div>' +
          '<div class="fi-cb-card-actions">' +
            '<a href="' + esc(atLink) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">↗ Open in Airtable</a>' +
          '</div>' +
        '</div>' +
        (ct.hotTip ? '<div class="fi-cb-mustdo"><strong>HOT TIP:</strong> ' + highlightGuidebookProseHtml(ct.hotTip) + '</div>' : '') +
        (kvHtml ? '<div class="fi-kv-grid">' + kvHtml + '</div>' : '') +
        (summary ? '<div class="fi-cb-prose">' + highlightGuidebookProseHtml(summary) + '</div>' : '') +
        (ct.notes ? '<div class="fi-cb-prose" style="white-space:pre-line;"><strong>Contractor Notes:</strong> ' + highlightGuidebookProseHtml(ct.notes) + '</div>' : '') +
        (ct.followUpNotes ? '<div class="fi-cb-prose muted" style="white-space:pre-line;"><strong>Follow Up Notes:</strong> ' + highlightGuidebookProseHtml(ct.followUpNotes) + '</div>' : '') +
      '</div>';
    }

    var syncStampText = cb.isLive
      ? ('5s Live Sync' + (cb.syncedAt ? (' · ' + formatSyncClock(cb.syncedAt)) : ''))
      : (wsUi.fiAtLiveLoading ? 'Syncing Live Airtable...' : ('Seeded (' + cb.cities.length + ' cities)'));

    var topMatchRecord = (codeMatchedContractors && codeMatchedContractors[0]) || matchedFromAddr || (filteredCities && filteredCities[0]) || (filteredContractors && filteredContractors[0]) || null;
    var directAirtableHref = (topMatchRecord && topMatchRecord.recordUrl)
      ? topMatchRecord.recordUrl
      : (codeMatchedContractors.length || flt === 'contractors'
          ? 'https://airtable.com/app2IR5bEsg3r9FHh/tbleB7x3CGKbV9wNc/viwD9IFEpRFr7Zcbr'
          : 'https://airtable.com/app2IR5bEsg3r9FHh/tblv0k58UhysHhnBa/viwJEuf1f8UnMMFKn');

    var hasSearchOrCode = Boolean(q || contractorCodeVal || matchedFromAddr);
    var overviewMatchCount = codeMatchedContractors.length + (matchedFromAddr ? 1 : 0);
    var searchResultLinkBar = hasSearchOrCode
      ? '<div class="fi-at-link-bar" id="ws-fi-at-direct-link-bar">' +
          '<div style="font-size:12px;">' +
            '<strong>Airtable Sync Ready</strong>' +
            (contractorCodeVal ? (' · Code <code>' + esc(contractorCodeVal) + '</code> (' + codeMatchedContractors.length + ' contractor match)') : '') +
            (q ? (' · Query "' + esc(wsUi.fiCodebookSearch) + '" (' + (filteredCities.length + filteredContractors.length) + ' matches)') : '') +
          '</div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-cb-tab" data-tab="overview">🎯 Contractor Overview</button>' +
            '<a href="' + esc(directAirtableHref) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">↗ Open Record in Airtable</a>' +
          '</div>' +
        '</div>'
      : '';

    var contractorMatchSectionHtml = '';
    if (contractorCodeVal) {
      contractorMatchSectionHtml = '<div id="ws-fi-contractor-match-box" style="display:flex; flex-direction:column; gap:10px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
          '<span style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Contractor Notes Lookup · Code "' + esc(contractorCodeVal) + '" (' + codeMatchedContractors.length + ')</span>' +
          (wsUi.fiContractorSearchLoading ? '<span class="status-pill status-break" style="font-size:10px;">Searching Airtable...</span>' : '') +
        '</div>' +
        (codeMatchedContractors.length
          ? codeMatchedContractors.slice(0, 5).map(function (ct) { return contractorCardHtml(ct, true); }).join('')
          : '<div class="empty-state" style="padding:12px;">' +
              (wsUi.fiContractorSearchError
                ? ('<span class="danger-text">' + esc(wsUi.fiContractorSearchError) + '</span>')
                : ('No Contractor Notes match code "' + esc(contractorCodeVal) + '" yet. Verify the contractor ID or click "↗ Open Record in Airtable".')) +
            '</div>') +
      '</div>';
    } else {
      contractorMatchSectionHtml = '<div id="ws-fi-contractor-match-box" style="display:none;"></div>';
    }

    var searchAndPortalsToolbar = '' +
      '<div class="fi-at-toolbar">' +
        '<div class="fi-at-search-group">' +
          '<input id="ws-fi-cb-search" class="input" type="search" style="flex:1 1 200px; padding:7px 11px; font-size:13px;" placeholder="Search city, MUST DO, contractor code/name, phone..." value="' + esc(wsUi.fiCodebookSearch || '') + '" autocomplete="off" />' +
          (stateOpts ? '<select id="ws-fi-at-state-filter" class="select" style="width:auto; padding:6px 9px; font-size:12px;" aria-label="State filter"><option value="all">All States</option>' + stateOpts + '</select>' : '') +
          (canAdmin ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-cb-add-modal">+ Note</button>' : '') +
          (canAdmin ? '<label class="btn btn-secondary btn-xs" style="cursor:pointer; margin:0;">📥 CSV<input id="ws-fi-cb-csv-file" type="file" accept=".csv" hidden /></label>' : '') +
        '</div>' +
        '<div class="fi-portal-tools-inline" id="ws-fi-portal-tools">' +
          '<span class="fi-portal-tools-lbl">Portal Tools:</span>' +
          portalToolsInlineHtml +
        '</div>' +
      '</div>';

    var visibleCities = filteredCities.filter(function (c) { return !matchedFromAddr || matchedFromAddr.city !== c.city; }).slice(0, 40);
    var visibleContractors = filteredContractors.slice(0, 30);

    var searchTabHtml = '' +
      '<div class="fi-at-scroll-body">' +
        searchAndPortalsToolbar +
        '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' +
          ['all:All (' + (cb.cities.length + cb.contractors.length) + ')', 'ca:CA Cities', 'oos:Out-of-State', 'contractors:Contractors (' + cb.contractors.length + ')'].map(function (pair) {
            var pts = pair.split(':');
            return '<button type="button" class="am-tab' + (flt === pts[0] ? ' active' : '') + '" style="font-size:11.5px; padding:5px 10px;" data-action="ws-fi-cb-filter" data-filter="' + pts[0] + '">' + esc(pts[1]) + '</button>';
          }).join('') +
        '</div>' +
        searchResultLinkBar +
        (matchedFromAddr ? cityCardHtml(matchedFromAddr, true) : '') +
        contractorMatchSectionHtml +
        (visibleCities.length
          ? '<div style="display:flex; flex-direction:column; gap:12px;">' + visibleCities.map(function (c) { return cityCardHtml(c, false); }).join('') + '</div>'
          : '') +
        (filteredCities.length > 40 ? '<div class="muted" style="font-size:11.5px; text-align:center; padding:4px 0;">Showing top 40 of ' + filteredCities.length + ' matching cities — narrow search or select a State.</div>' : '') +
        (visibleContractors.length
          ? '<div style="margin-top:6px;"><div style="font-size:11.5px; font-weight:800; color:var(--text-muted); margin-bottom:8px; text-transform:uppercase; letter-spacing:0.04em;">Contractor Notes &amp; Ladders (' + filteredContractors.length + ')</div>' +
              '<div style="display:flex; flex-direction:column; gap:10px;">' + visibleContractors.map(function (ct) { return contractorCardHtml(ct, false); }).join('') + '</div></div>'
          : '') +
        ((!filteredCities.length && !filteredContractors.length && !contractorCodeVal) ? '<div class="empty-state">No city or contractor rules match "' + esc(wsUi.fiCodebookSearch) + '".</div>' : '') +
      '</div>';

    var combinedLogins = (cb.portalLogins || []).concat(cb.maPortalEntries || []).filter(function (lg) {
      if (!lg) return false;
      if (!q) return true;
      return [lg.city, lg.contractor, lg.username, lg.notes, lg.source].join(' ').toLowerCase().indexOf(q) !== -1;
    });
    var filteredInspectors = (cb.inspectors || []).filter(function (ins) {
      if (!ins) return false;
      if (!q) return true;
      return [ins.name, ins.city, ins.email, ins.phone, ins.notes].join(' ').toLowerCase().indexOf(q) !== -1;
    });

    var loginsTabHtml = '' +
      '<div class="fi-at-scroll-body">' +
        searchAndPortalsToolbar +
        '<div style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.04em;">Online Portal Logins &amp; MA Codebook (' + combinedLogins.length + ')</div>' +
        (combinedLogins.length
          ? combinedLogins.slice(0, 45).map(function (lg) {
              return '<div class="fi-login-row">' +
                '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
                  '<div><strong style="font-size:13px;">' + esc(lg.city || 'Portal') + '</strong>' + (lg.contractor ? ' · <span class="muted">' + esc(lg.contractor) + '</span>' : '') + (lg.source ? ' <span class="fi-readonly-badge">' + esc(lg.source) + '</span>' : '') + '</div>' +
                  '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
                    (lg.recordUrl ? '<a href="' + esc(lg.recordUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-xs">↗ Airtable</a>' : '') +
                    (lg.link ? '<a href="' + esc(lg.link) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">↗ Portal</a>' : '') +
                    (lg.username ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-at-copy" data-copy-label="Username" data-copy-val="' + esc(lg.username) + '">Copy User</button>' : '') +
                    (lg.password ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-at-copy" data-copy-label="Password" data-copy-val="' + esc(lg.password) + '">Copy Pass</button>' : '') +
                  '</div>' +
                '</div>' +
                '<div style="font-size:12px; color:var(--text-secondary); margin-top:4px; line-height:1.45;">' +
                  (lg.username ? ('User: <code>' + esc(lg.username) + '</code>') : '') +
                  (lg.password ? (' · Pass: <code>••••••••</code>') : '') +
                  (lg.phone ? (' · Phone: <code>' + esc(lg.phone) + '</code>') : '') +
                  (lg.notes ? (' · ' + esc(lg.notes)) : '') +
                '</div>' +
              '</div>';
            }).join('')
          : '<div class="empty-state">No live Airtable portal logins loaded yet.</div>') +
        (filteredInspectors.length
          ? '<div style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-top:6px;">Inspector Contacts (' + filteredInspectors.length + ')</div>' +
            filteredInspectors.slice(0, 30).map(function (ins) {
              return '<div class="fi-cb-card">' +
                '<div class="fi-cb-card-head"><strong>' + esc(ins.name) + '</strong><span class="muted" style="font-size:11.5px;">' + esc(ins.city || '') + '</span></div>' +
                '<div class="fi-kv-grid">' +
                  kvCell('Phone', ins.phone, true) +
                  kvCell('Email', ins.email) +
                '</div>' +
                (ins.notes ? '<div class="fi-cb-prose">' + esc(ins.notes) + '</div>' : '') +
              '</div>';
            }).join('')
          : '') +
      '</div>';

    var scriptList = (Solari.Fi02Data && Array.isArray(Solari.Fi02Data.FI_CALL_SCRIPT)) ? Solari.Fi02Data.FI_CALL_SCRIPT : [];
    var tpls = (Solari.Fi02Data && Solari.Fi02Data.SOP_V13 && Solari.Fi02Data.SOP_V13.templates) || {};
    var scriptTabHtml = '' +
      '<div class="fi-at-scroll-body">' +
        '<div style="font-size:12px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Sample Call Flow — Scheduling Team</div>' +
        scriptList.map(function (sc) {
          return '<div class="fi-script-step">' +
            '<strong>' + esc(sc.step) + '</strong>' +
            (sc.script ? '<div style="font-size:12.5px; color:var(--text-secondary); margin-top:4px; line-height:1.5;">' + esc(sc.script) + '</div>' : '') +
            (sc.bullets ? '<ul style="margin:6px 0 0 18px; padding:0; font-size:12px; color:var(--text-secondary); line-height:1.55;">' + sc.bullets.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul>' : '') +
          '</div>';
        }).join('') +
        '<div style="font-size:12px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-top:4px;">1-Click Auto-Filled Templates (Reads Active Job Form)</div>' +
        '<div style="display:flex; flex-wrap:wrap; gap:8px;">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-copy-tpl" data-tpl="voicemail">📞 City Voicemail Script</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-copy-tpl" data-tpl="sms">💬 H/O Confirmation SMS</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-copy-tpl" data-tpl="ladderEmail">🪜 Ladder Email (Robert)</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-copy-tpl" data-tpl="techEmail">🔧 Tech On-Site Email</button>' +
          '<button type="button" class="btn btn-primary btn-xs" data-action="ws-fi-copy-ext-notes">📋 6-Item External Notes</button>' +
        '</div>' +
        (cb.procedures && cb.procedures.length
          ? '<div style="font-size:12px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-top:6px;">Procedures / Training Notes (Live Airtable · Read-Only)</div>' +
            cb.procedures.slice(0, 20).map(function (pr) {
              return '<div class="fi-cb-card">' +
                '<div class="fi-cb-card-head"><strong>' + esc(pr.name) + '</strong>' + (pr.category ? '<span class="status-pill status-out" style="font-size:10px;">' + esc(pr.category) + '</span>' : '') + '</div>' +
                (pr.notes ? '<div class="fi-cb-prose" style="white-space:pre-line;">' + esc(pr.notes) + '</div>' : '') +
              '</div>';
            }).join('')
          : '') +
        (tpls.hoConfirmNoLadder ? '<div style="font-size:11.5px; color:var(--text-muted); padding:10px 12px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border); line-height:1.45;"><strong>Mandatory Non-Guarantee Disclaimer:</strong> "Requested dates and inspection time frames are not guaranteed and remain subject to city inspector availability."</div>' : '') +
      '</div>';

    var expBases = Array.isArray(wsUi.fiAtExplorerBases) ? wsUi.fiAtExplorerBases : [];
    var expTables = Array.isArray(wsUi.fiAtExplorerTables) ? wsUi.fiAtExplorerTables : [];
    var expRecs = Array.isArray(wsUi.fiAtExplorerRecords) ? wsUi.fiAtExplorerRecords : [];
    var expSearch = String(wsUi.fiAtExplorerSearch || '').trim().toLowerCase();
    var filteredExpRecs = expSearch
      ? expRecs.filter(function (rec) { return JSON.stringify((rec && rec.fields) || rec || {}).toLowerCase().indexOf(expSearch) !== -1; })
      : expRecs;

    var baseOptsHtml = (expBases.length ? expBases : [
      { id: 'app2IR5bEsg3r9FHh', name: 'Final Inspections Code Book (Copy)' },
      { id: 'appaAklEaONxeTwJn', name: 'MASSACHUSETTS Code Book' },
      { id: 'appLktFVCrxGaM7oa', name: 'CALIFORNIA MASTER CODE BOOK' },
      { id: 'appUjyqBny7zCFd5U', name: 'CONTRACTORS GUIDE (August 21, 2025)' }
    ]).map(function (b) {
      return '<option value="' + esc(b.id) + '"' + (wsUi.fiAtExplorerBaseId === b.id ? ' selected' : '') + '>' + esc(b.name) + '</option>';
    }).join('');
    var tableOptsHtml = expTables.length
      ? expTables.map(function (tb) {
          return '<option value="' + esc(tb.id) + '"' + (wsUi.fiAtExplorerTableId === tb.id ? ' selected' : '') + '>' + esc(tb.name) + '</option>';
        }).join('')
      : '<option value="">Select Base or click Load Bases...</option>';

    var explorerTabHtml = '' +
      '<div class="fi-at-scroll-body">' +
        '<div style="padding:9px 12px; border-radius:8px; background:#eff6ff; border:1px solid #bfdbfe; font-size:12px; color:#1e3a8a; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
          '<span>🔒 <strong>Read-Only Airtable Explorer</strong> — Browse all accessible bases &amp; tables live.</span>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-at-explorer-load-bases">↻ Load All Bases</button>' +
        '</div>' +
        '<div class="grid-2" style="gap:8px;">' +
          '<select id="ws-fi-at-base-sel" class="select" style="font-size:12px; padding:6px 9px;" aria-label="Airtable Base">' + baseOptsHtml + '</select>' +
          '<select id="ws-fi-at-table-sel" class="select" style="font-size:12px; padding:6px 9px;" aria-label="Airtable Table">' + tableOptsHtml + '</select>' +
        '</div>' +
        '<div style="display:flex; gap:8px; align-items:center;">' +
          '<input id="ws-fi-at-explorer-search" class="input" type="search" style="flex:1; padding:7px 10px; font-size:12.5px;" placeholder="Filter / search any field in selected table..." value="' + esc(wsUi.fiAtExplorerSearch || '') + '" />' +
          '<button type="button" class="btn btn-primary btn-xs" data-action="ws-fi-at-explorer-search-btn">Search Server</button>' +
        '</div>' +
        (wsUi.fiAtExplorerError ? '<div class="danger-text" style="font-size:12px;">' + esc(wsUi.fiAtExplorerError) + '</div>' : '') +
        (wsUi.fiAtExplorerLoading
          ? '<div class="empty-state">Loading read-only Airtable records...</div>'
          : (filteredExpRecs.length
              ? filteredExpRecs.slice(0, 40).map(function (rec) {
                  var flds = (rec && rec.fields) || {};
                  var keys = Object.keys(flds).filter(function (k) {
                    var v = flds[k];
                    return v !== null && v !== undefined && String(v).trim() !== '';
                  });
                  var titleKey = keys[0] || '';
                  var titleVal = titleKey ? String(flds[titleKey]) : (rec.id || 'Record');
                  var expAtUrl = rec.recordUrl || ('https://airtable.com/' + esc(wsUi.fiAtExplorerBaseId || 'app2IR5bEsg3r9FHh') + (wsUi.fiAtExplorerTableId ? ('/' + esc(wsUi.fiAtExplorerTableId)) : '') + (rec.id ? ('/' + esc(rec.id)) : ''));
                  return '<div class="fi-cb-card">' +
                    '<div class="fi-cb-card-head">' +
                      '<strong style="font-size:13px;">' + esc(titleVal) + '</strong>' +
                      '<a href="' + esc(expAtUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-xs">↗ Airtable</a>' +
                    '</div>' +
                    '<div class="fi-kv-grid">' +
                      keys.slice(1, 14).map(function (k) {
                        var rawVal = Array.isArray(flds[k]) ? flds[k].map(function (x) { return (x && x.name) ? x.name : String(x); }).join(', ') : String(flds[k]);
                        return kvCell(k, rawVal.slice(0, 220));
                      }).join('') +
                    '</div>' +
                  '</div>';
                }).join('')
              : '<div class="empty-state">Pick any Base &amp; Table above (or click "↻ Load All Bases") to inspect live Airtable records read-only.</div>')) +
        '<details style="margin-top:6px; border:1px solid var(--border); border-radius:8px; padding:9px 11px; background:var(--surface-subtle);">' +
          '<summary style="cursor:pointer; font-size:12px; font-weight:700;">Optional: Legacy Read-Only Airtable View Embed</summary>' +
          '<div style="margin-top:8px; display:flex; flex-direction:column; gap:6px;">' +
            (canAdmin
              ? '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
                  '<input id="ws-fi-at-embed-url" class="input" type="url" style="flex:1 1 220px; padding:5px 9px; font-size:12px;" placeholder="https://airtable.com/app.../shr..." value="' + esc(cb.embedUrl) + '" />' +
                  '<button type="button" class="btn btn-primary btn-xs" data-action="ws-fi-at-save-embed">Save Embed URL</button>' +
                '</div>'
              : '') +
            (cb.embedUrl ? '<iframe class="mc-portal-iframe" style="height:260px;" src="' + esc(cb.embedUrl) + '" title="Airtable Codebook Read-Only View"></iframe>' : '<span class="muted" style="font-size:11.5px;">No shared embed URL saved.</span>') +
          '</div>' +
        '</details>' +
      '</div>';

    var isFiSidecar = wsUi.selectedWfId === 'ipermit-final-inspection';
    var fiFuTodayPt = (Solari.Time && Solari.Time.getDateKeyInZone)
      ? Solari.Time.getDateKeyInZone(Solari.Time.now(), 'America/Los_Angeles')
      : '';
    var fiSidecarOpenFu = isFiSidecar
      ? (state.workspaceLogs || []).filter(function (l) {
          return l && l.workflowId === 'ipermit-final-inspection' && l.needsFollowUp && !l.followUpResolved && emp && l.employeeId === emp.id;
        })
      : [];
    var fiSidecarFuCount = fiSidecarOpenFu.length;
    var fiSidecarOverdue = fiSidecarOpenFu.filter(function (l) { return !l.followUpDueDate || l.followUpDueDate <= fiFuTodayPt; }).length;

    var followupsTabHtml = '';
    if (isFiSidecar) {
      var quickFuCards = fiSidecarOpenFu.map(function (l) {
        var isDue = !l.followUpDueDate || l.followUpDueDate <= fiFuTodayPt;
        return '<div class="fi-alert-row' + (isDue ? ' is-overdue' : '') + '">' +
          '<div style="min-width:0; flex:1;">' +
            '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
              '<button type="button" class="btn-ghost tabular" data-action="ws-fi-inspect-job" data-log-id="' + esc(l.id) + '" style="padding:0; font-weight:800; color:var(--primary); text-decoration:underline; cursor:pointer; font-size:12px;">#' + esc(l.jobNumber || l.caseNumber) + '</button>' +
              '<span class="status-pill ' + (isDue ? 'status-late' : 'status-break') + '" style="font-size:10px; padding:1px 6px;">' + (isDue ? 'DUE / OVERDUE' : ('Due ' + esc(l.followUpDueDate))) + '</span>' +
              '<span style="font-size:11.5px; font-weight:600;">' + esc(l.homeownerName || 'Homeowner') + '</span>' +
              '<span class="muted" style="font-size:11px;">· ' + esc(l.disposition || l.status) + '</span>' +
            '</div>' +
            '<div style="font-size:11px; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' +
              esc(l.address || '') + ((l.tags && l.tags.length) ? (' · ' + esc(l.tags.slice(0, 3).join(', '))) : '') +
            '</div>' +
          '</div>' +
          '<div style="display:flex; gap:5px; flex-shrink:0;">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-load-log" data-log-id="' + esc(l.id) + '">Load</button>' +
            '<button type="button" class="btn btn-emerald btn-xs" data-action="ws-fi-resolve-followup" data-log-id="' + esc(l.id) + '">✓ Resolve</button>' +
          '</div>' +
        '</div>';
      }).join('');

      followupsTabHtml = '<div class="fi-at-scroll-body" id="ws-fi-followups-pane">' +
        '<div class="fi-sidecar-fu-summary">' +
          '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<strong style="font-size:12.5px;">🔔 Active Follow-Ups (' + fiSidecarFuCount + ')</strong>' +
            (fiSidecarOverdue > 0 ? '<span class="status-pill status-late tabular" style="font-size:10px;">' + fiSidecarOverdue + ' Due / Overdue</span>' : '') +
            (fiSidecarFuCount === 0 ? '<span class="status-pill status-in" style="font-size:10px;">All Clear</span>' : '') +
          '</div>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-open-followup-modal">↗ Full Ledger Modal</button>' +
        '</div>' +
        (quickFuCards
          ? ('<div style="display:flex; flex-direction:column; gap:6px;">' + quickFuCards + '</div>')
          : '<div class="fi-overview-empty" style="text-align:center;">✓ No pending follow-ups assigned to you. All jobs are clear.</div>') +
        '<div class="fi-sidecar-ledger-divider"><span>Recent Tracking Ledger</span></div>' +
        renderFinalInspectionLedger(state, emp) +
      '</div>';
    }

    var overviewTabHtml = '' +
      '<div class="fi-at-scroll-body" id="ws-fi-overview-pane">' +
        (isFiSidecar ? '' : '<div class="fi-at-toolbar">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<div class="fi-portal-tools-inline" id="ws-fi-portal-tools">' +
              '<span class="fi-portal-tools-lbl">Portal Tools:</span>' +
              portalToolsInlineHtml +
            '</div>' +
            ((codeMatchedContractors.length || matchedFromAddr)
              ? '<a href="' + esc(directAirtableHref) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">↗ Open Record in Airtable</a>'
              : '') +
          '</div>' +
        '</div>') +
        '<div class="fi-overview-section" id="ws-fi-overview-address">' +
          '<div class="fi-overview-head">' +
            '<span class="fi-overview-title">Auto-Match Address' + (matchedFromAddr ? (' · ' + esc(matchedFromAddr.city)) : '') + '</span>' +
            ((isFiSidecar && (codeMatchedContractors.length || matchedFromAddr))
              ? '<a href="' + esc(directAirtableHref) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs">Airtable Record ↗</a>'
              : '') +
          '</div>' +
          (String(wsUi.fiDraftAddress || '').trim()
            ? (matchedFromAddr
                ? cityCardHtml(matchedFromAddr, true)
                : '<div class="fi-overview-empty">No city/county guide auto-matched <strong>' + esc(wsUi.fiDraftAddress) + '</strong> yet. Include the city name (and state if out-of-state).</div>')
            : '<div class="fi-overview-empty">Enter a <strong>Job Address</strong> with city name on the left to show only its auto-matched jurisdiction rules, logins &amp; inspector contacts here.</div>') +
        '</div>' +
        '<div class="fi-overview-section" id="ws-fi-overview-contractor">' +
          '<div class="fi-overview-head">' +
            '<span class="fi-overview-title">Contractor Notes' + (contractorCodeVal ? (' · Code "' + esc(contractorCodeVal) + '"') : '') + ' (' + codeMatchedContractors.length + ')</span>' +
            (wsUi.fiContractorSearchLoading ? '<span class="status-pill status-break" style="font-size:10px;">Searching Airtable...</span>' : '') +
          '</div>' +
          (contractorCodeVal
            ? (codeMatchedContractors.length
                ? codeMatchedContractors.slice(0, 5).map(function (ct) { return contractorCardHtml(ct, true); }).join('')
                : '<div class="fi-overview-empty">' +
                    (wsUi.fiContractorSearchError
                      ? ('<span class="danger-text">' + esc(wsUi.fiContractorSearchError) + '</span>')
                      : ('No Contractor Notes matched code <strong>' + esc(contractorCodeVal) + '</strong>. Verify the ID or check the Search tab.')) +
                  '</div>')
            : '<div class="fi-overview-empty">Enter a <strong>Contractor Code</strong> (e.g., <code>CS-103140</code>) on the left to show only its auto-matched contractor details &amp; notes here.</div>') +
        '</div>' +
      '</div>';

    var bodyHtml = (isFiSidecar && curTab === 'followups')
      ? followupsTabHtml
      : (curTab === 'overview'
          ? overviewTabHtml
          : (curTab === 'logins'
              ? loginsTabHtml
              : (curTab === 'script'
                  ? scriptTabHtml
                  : ((curTab === 'explorer' || curTab === 'embed') ? explorerTabHtml : searchTabHtml))));

    if (isFiSidecar) {
      var syncShortLabel = cb.isLive ? '5s Live Sync' : (wsUi.fiAtLiveError ? 'Sync Issue' : '5s Live Sync');
      return '<div id="ws-fi-airtable-pane" class="fi-sidecar-root">' +
        '<div class="fi-sidecar-tabbar">' +
          '<div class="am-tabs fi-sidecar-tabs" role="tablist">' +
            '<button type="button" role="tab" aria-selected="' + (curTab === 'followups' ? 'true' : 'false') + '" class="am-tab' + (curTab === 'followups' ? ' active' : '') + (fiSidecarFuCount > 0 ? ' has-due' : '') + '" data-action="ws-fi-cb-tab" data-tab="followups">Follow-Ups (' + fiSidecarFuCount + ')</button>' +
            '<button type="button" role="tab" aria-selected="' + (curTab === 'overview' ? 'true' : 'false') + '" class="am-tab' + (curTab === 'overview' ? ' active' : '') + '" data-action="ws-fi-cb-tab" data-tab="overview">Overview' + (overviewMatchCount > 0 ? (' (' + overviewMatchCount + ')') : '') + '</button>' +
            '<button type="button" role="tab" aria-selected="' + (curTab === 'logins' ? 'true' : 'false') + '" class="am-tab' + (curTab === 'logins' ? ' active' : '') + '" data-action="ws-fi-cb-tab" data-tab="logins">Logins &amp; Contacts</button>' +
            '<button type="button" role="tab" aria-selected="' + (curTab === 'search' ? 'true' : 'false') + '" class="am-tab' + (curTab === 'search' ? ' active' : '') + '" data-action="ws-fi-cb-tab" data-tab="search">Search</button>' +
            '<button type="button" role="tab" aria-selected="' + (curTab === 'script' ? 'true' : 'false') + '" class="am-tab' + (curTab === 'script' ? ' active' : '') + '" data-action="ws-fi-cb-tab" data-tab="script">Script &amp; SOP</button>' +
            '<button type="button" role="tab" aria-selected="' + (curTab === 'explorer' || curTab === 'embed' ? 'true' : 'false') + '" class="am-tab' + (curTab === 'explorer' || curTab === 'embed' ? ' active' : '') + '" data-action="ws-fi-cb-tab" data-tab="explorer">All Bases</button>' +
          '</div>' +
          '<div class="fi-sidecar-sync-group">' +
            '<span id="ws-fi-at-sync-stamp" class="fi-sync-pill ' + (cb.isLive ? 'is-live' : (wsUi.fiAtLiveError ? 'is-err' : 'is-idle')) + ' tabular" title="' + esc(wsUi.fiAtLiveError || syncStampText) + '">' + esc(syncShortLabel) + '</span>' +
            '<button type="button" class="btn btn-secondary btn-xs fi-sync-btn" data-action="ws-fi-at-sync" title="Sync Airtable now"' + (wsUi.fiAtLiveLoading ? ' disabled' : '') + '>↻</button>' +
          '</div>' +
        '</div>' +
        bodyHtml +
      '</div>';
    }

    return '<div id="ws-fi-airtable-pane" style="display:flex; flex-direction:column; flex:1 1 auto; overflow:hidden;">' +
      '<div style="padding:9px 14px; border-bottom:1px solid var(--border); background:var(--surface-subtle); display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; flex-shrink:0;">' +
        '<div class="am-tabs" style="margin:0;">' +
          '<button type="button" class="am-tab' + (curTab === 'overview' ? ' active' : '') + '" data-action="ws-fi-cb-tab" data-tab="overview">🎯 Contractor Overview' + (overviewMatchCount > 0 ? (' (' + overviewMatchCount + ')') : '') + '</button>' +
          '<button type="button" class="am-tab' + (curTab === 'search' ? ' active' : '') + '" data-action="ws-fi-cb-tab" data-tab="search">🔍 Search &amp; Find</button>' +
          '<button type="button" class="am-tab' + (curTab === 'logins' ? ' active' : '') + '" data-action="ws-fi-cb-tab" data-tab="logins">🔑 Logins &amp; Contacts</button>' +
          '<button type="button" class="am-tab' + (curTab === 'script' ? ' active' : '') + '" data-action="ws-fi-cb-tab" data-tab="script">📞 Script &amp; SOP</button>' +
          '<button type="button" class="am-tab' + (curTab === 'explorer' || curTab === 'embed' ? ' active' : '') + '" data-action="ws-fi-cb-tab" data-tab="explorer">📚 All Bases</button>' +
        '</div>' +
        '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
          '<span id="ws-fi-at-sync-stamp" class="status-pill ' + (cb.isLive ? 'status-in' : (wsUi.fiAtLiveError ? 'status-late' : 'status-out')) + ' tabular" style="font-size:10.5px;"' + (wsUi.fiAtLiveError ? (' title="' + esc(wsUi.fiAtLiveError) + '"') : '') + '>' + esc(wsUi.fiAtLiveError && !cb.isLive ? ('Sync Issue · ' + syncStampText) : syncStampText) + '</span>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-at-sync"' + (wsUi.fiAtLiveLoading ? ' disabled' : '') + '>↻ Sync</button>' +
        '</div>' +
      '</div>' +
      bodyHtml +
    '</div>';
  }

  function renderFinalInspectionLedger(state, emp, opts) {
    var isModal = Boolean(opts && opts.isModal);
    var isSup = Boolean(Solari.Store && Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp());
    var mineOnly = !isSup || Boolean(wsUi.fiLedgerMineOnly);
    var todayPt = Solari.Time.getDateKeyInZone(Solari.Time.now(), 'America/Los_Angeles');
    var allLogs = (state.workspaceLogs || []).filter(function (l) {
      if (!l || l.workflowId !== 'ipermit-final-inspection') return false;
      if (mineOnly) return Boolean(emp && l.employeeId === emp.id);
      return isSup || Boolean(emp && l.employeeId === emp.id);
    });
    var openFuCount = allLogs.filter(function (l) { return l.needsFollowUp && !l.followUpResolved; }).length;
    var overdueCount = allLogs.filter(function (l) { return l.needsFollowUp && !l.followUpResolved && (!l.followUpDueDate || l.followUpDueDate <= todayPt); }).length;
    var flt = wsUi.fiLedgerFilter || 'all';
    var q = String(wsUi.fiLedgerSearch || '').trim().toLowerCase();
    var isScheduledFiLog = function (l) {
      return /^(Final Scheduled|Rough Scheduled|Re-?Scheduled|Scheduled|Scheduled by Other)$/i.test(String((l && (l.disposition || l.status)) || '').trim());
    };
    var isArsFiLedgerLog = function (l) {
      return Boolean(l && (l.fiTrack === 'ars-outbound' || l.subWorkflow === 'outbound' || /^\[(ARS Outbound|Outbound CA)/i.test(String(l.notes || ''))));
    };
    var logs = allLogs.filter(function (l) {
      if (flt === 'followup' && !(l.needsFollowUp && !l.followUpResolved)) return false;
      if (flt === 'overdue' && !(l.needsFollowUp && !l.followUpResolved && (!l.followUpDueDate || l.followUpDueDate <= todayPt))) return false;
      if (flt === 'scheduled' && !isScheduledFiLog(l)) return false;
      if (q) {
        var hay = [l.jobNumber, l.caseNumber, l.contractorCode, l.homeownerName, l.address, l.phoneNumber, l.permitNumber, l.disposition, l.status, (l.tags || []).join(' '), l.notes, l.company].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    var expandedMap = wsUi.fiLedgerExpandedIds || {};
    var fiCanEdit = canEditLedger();
    var fiPendingMap = getPendingCorrectionMap(state, 'final-inspection');

    var rows = logs.map(function (l) {
      var st = String(l.disposition || l.status || 'Completed');
      var stCls = isScheduledFiLog(l) ? 'status-in' : (l.needsFollowUp && !l.followUpResolved ? 'status-break' : 'status-out');
      var isArsLog = isArsFiLedgerLog(l);
      var isDue = Boolean(l.needsFollowUp && !l.followUpResolved && (!l.followUpDueDate || l.followUpDueDate <= todayPt));
      var isExp = Boolean(expandedMap[l.id]);
      var tags = Array.isArray(l.tags) ? l.tags : [];
      var tagHtml = tags.slice(0, 2).map(function (tg) {
        return '<span class="status-pill status-out" style="font-size:10px; padding:1px 6px; margin-right:4px;">' + esc(tg) + '</span>';
      }).join('') + (tags.length > 2 ? ('<span class="muted" style="font-size:10.5px;">+' + (tags.length - 2) + ' more</span>') : '');
      var fiPend = fiPendingMap[l.id];
      var fiCorrCnt = Array.isArray(l.correctionHistory) ? l.correctionHistory.length : 0;
      var fuHtml = (l.needsFollowUp && !l.followUpResolved)
        ? ('<div style="font-size:11px; margin-top:4px; color:' + (isDue ? '#b91c1c' : '#92400e') + '; font-weight:700;">🔔 ' + (isDue ? 'OVERDUE / DUE' : ('Due ' + esc(l.followUpDueDate))) + '</div>')
        : (l.followUpResolved ? '<div style="font-size:11px; margin-top:4px; color:#047857;">✓ Resolved</div>' : '');
      if (fiCorrCnt > 0) fuHtml += '<div style="margin-top:3px;"><span class="status-pill status-billable" style="font-size:9.5px; padding:1px 5px;" title="Edited ' + fiCorrCnt + ' time(s)">✎ Corrected ' + fiCorrCnt + 'x</span></div>';

      var mainRow = '<tr class="' + (isDue ? 'is-overdue-row' : '') + '">' +
        '<td class="tabular" style="white-space:nowrap;">' +
          '<button type="button" class="btn-ghost tabular" data-action="ws-fi-inspect-job" data-log-id="' + esc(l.id) + '" style="padding:0; font-weight:800; color:var(--primary, #2563eb); text-decoration:underline; cursor:pointer;" title="Click to inspect full Final Inspection job details">#' + esc(l.jobNumber || l.caseNumber) + '</button>' +
          '<div class="muted" style="font-size:11px;">' + esc(l.lockedDate || Solari.Time.getDateKeyInZone(l.createdAt || Date.now(), 'America/Los_Angeles')) + ' PT</div>' +
          (l.contractorCode ? ('<div style="margin-top:3px;"><span class="status-pill status-billable" style="font-size:10px; padding:1px 6px;">' + esc(l.contractorCode) + '</span></div>') : '') +
        '</td>' +
        '<td>' +
          '<strong>' + esc(l.homeownerName || '—') + '</strong>' +
          '<div class="muted" style="font-size:11.5px; max-width:250px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="' + esc(l.address || '') + '">' + esc(l.address || '—') + '</div>' +
          (l.phoneNumber ? ('<div class="muted tabular" style="font-size:11px;">' + esc(l.phoneNumber) + '</div>') : '') +
        '</td>' +
        '<td class="tabular">' +
          '<strong>' + esc(l.preferredDate || '—') + '</strong>' +
          '<div class="muted" style="font-size:11px; margin-top:2px;">' + esc(l.ladder || 'No Ladder Needed') + '</div>' +
        '</td>' +
        '<td>' +
          '<span class="status-pill ' + stCls + '" style="font-size:10.5px;">' + esc(st) + '</span>' +
          (isArsLog ? ('<div style="margin-top:4px;"><span class="status-pill status-billable" style="font-size:10px; padding:1px 6px;">📞 ARS Outbound' + (Number(l.numberOfCalls || 0) > 0 ? (' · Call #' + Number(l.numberOfCalls)) : '') + '</span></div>') : '') +
          fuHtml +
          (tagHtml ? ('<div style="margin-top:5px;">' + tagHtml + '</div>') : '') +
        '</td>' +
        '<td style="white-space:nowrap; text-align:right;">' +
          '<div style="display:flex; gap:5px; justify-content:flex-end; flex-wrap:wrap;">' +
            ((fiCanEdit || (l.needsFollowUp && !l.followUpResolved)) ? '<button type="button" class="btn btn-primary btn-xs" data-action="ws-fi-load-log" data-log-id="' + esc(l.id) + '">Load</button>' : '') +
            (fiCanEdit
              ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-ledger-edit" data-ledger-type="final-inspection" data-record-id="' + esc(l.id) + '">✎ Edit</button>'
              : '<button type="button" class="btn ' + (fiPend ? 'btn-secondary' : 'btn-primary') + ' btn-xs" data-action="ws-ledger-request-edit" data-ledger-type="final-inspection" data-record-id="' + esc(l.id) + '">' + (fiPend ? '⏳ Pending' : '📝 Request') + '</button>') +
            ((l.needsFollowUp && !l.followUpResolved) ? '<button type="button" class="btn btn-emerald btn-xs" data-action="ws-fi-resolve-followup" data-log-id="' + esc(l.id) + '">✓ Resolve</button>' : '') +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ledger-toggle-detail" data-log-id="' + esc(l.id) + '">' + (isExp ? 'Hide ▴' : 'Details ▾') + '</button>' +
          '</div>' +
        '</td>' +
      '</tr>';

      var detailRow = isExp
        ? '<tr class="fi-fu-detail-row"><td colspan="5">' +
            '<div class="fi-fu-detail-grid">' +
              '<div><span class="fi-kv-label">Permit #</span><div class="fi-kv-val">' + esc(l.permitNumber || '—') + '</div></div>' +
              '<div><span class="fi-kv-label">Permit Readiness</span><div class="fi-kv-val">' + esc(l.permitStatus || '—') + '</div></div>' +
              '<div><span class="fi-kv-label">Inspector Required</span><div class="fi-kv-val">' + esc(l.inspectorRequired || '—') + '</div></div>' +
              '<div><span class="fi-kv-label">System Location</span><div class="fi-kv-val">' + esc(l.systemLocation || '—') + '</div></div>' +
              '<div><span class="fi-kv-label">Gate Code / Access</span><div class="fi-kv-val">' + esc(l.gateCode || '—') + '</div></div>' +
              '<div><span class="fi-kv-label">Backup Date &amp; AHT</span><div class="fi-kv-val tabular">' + esc(l.backupDate || '—') + ' · ' + (Number(l.handlingSec) > 0 ? formatMmSs(l.handlingSec) : '—') + '</div></div>' +
              '<div style="grid-column:1 / -1;"><span class="fi-kv-label">Call Notes</span><div class="fi-kv-val">' + esc(l.notes || '—') + '</div></div>' +
            '</div>' +
            (fiCanEdit ? ('<div style="display:flex; justify-content:flex-end; margin-top:8px;">' +
              '<button type="button" class="btn-ghost btn-xs danger-text" data-action="ws-delete-log" data-log-id="' + esc(l.id) + '">Remove Entry</button>' +
            '</div>') : '') +
          '</td></tr>'
        : '';

      return mainRow + detailRow;
    }).join('');

    var filterPillsHtml = [
      ['all', 'All (' + allLogs.length + ')'],
      ['followup', '🔔 Follow-Up (' + openFuCount + ')'],
      ['overdue', '⚠ Overdue (' + overdueCount + ')'],
      ['scheduled', '✓ Scheduled']
    ].map(function (pair) {
      return '<button type="button" class="am-tab' + (flt === pair[0] ? ' active' : '') + '" style="font-size:11.5px; padding:5px 10px;" data-action="ws-fi-ledger-filter-pill" data-filter="' + pair[0] + '">' + esc(pair[1]) + '</button>';
    }).join('');

    var rootAttr = isModal ? ' id="ws-fi-ledger-modal-root" class="fi-fu-modal-wrap"' : ' data-ws-ledger-scroll="1" style="padding:14px; display:flex; flex-direction:column; gap:12px; overflow-y:auto; flex:1 1 auto;"';
    return '<div' + rootAttr + '>' +
      renderCorrectionQueueBar(state, 'final-inspection', emp) +
      '<div class="fi-fu-kpi-strip">' +
        '<span class="fi-fu-kpi-pill tabular">Total Logs: ' + allLogs.length + '</span>' +
        '<span class="fi-fu-kpi-pill is-warn tabular">🔔 Open Follow-Ups: ' + openFuCount + '</span>' +
        '<span class="fi-fu-kpi-pill is-danger tabular">⚠ Overdue / Due Today: ' + overdueCount + '</span>' +
        (isSup ? '<button type="button" class="btn btn-secondary btn-xs" style="margin-left:auto;" data-action="ws-fi-ledger-toggle-mine">' + (mineOnly ? 'Showing: My Jobs Only' : 'Showing: All Team Jobs') + '</button>' : '') +
      '</div>' +
      '<div class="fi-fu-toolbar">' +
        '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' + filterPillsHtml + '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
          '<input id="ws-fi-ledger-search" class="input" type="search" style="width:210px; padding:6px 10px; font-size:12px;" placeholder="Search Job#, code, address, phone..." value="' + esc(wsUi.fiLedgerSearch || '') + '" />' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-export-csv">Export CSV</button>' +
        '</div>' +
      '</div>' +
      '<div class="table-wrap" style="' + (isModal ? 'max-height:58vh; overflow-y:auto;' : 'flex:1 1 auto;') + '">' +
        '<table class="fi-fu-table"><thead><tr><th>Job &amp; Date</th><th>Homeowner &amp; Address</th><th>Pref. Date &amp; Prep</th><th>Status &amp; Follow-Up</th><th style="text-align:right;">Actions</th></tr></thead>' +
        '<tbody>' + (rows || '<tr><td colspan="5" class="empty-state" style="padding:26px 16px;">No Final Inspection entries match this filter.</td></tr>') + '</tbody></table>' +
      '</div>' +
    '</div>';
  }

  function renderStandardLedger(state, emp, currentProj) {
    var tz = state.selectedTimezone || 'America/Los_Angeles';
    var now = Solari.Time.now();
    var stdCanEdit = canEditLedger();
    var stdPendingMap = getPendingCorrectionMap(state, 'standard');
    var logs = (state.workspaceLogs || []).filter(function (l) {
      return l && l.workflowId === currentProj.id && (stdCanEdit || l.employeeId === emp.id);
    });
    var rows = logs.map(function (l) {
      var stCls = l.status === 'Completed' || l.status === 'Submitted' ? 'status-in' : 'status-break';
      var stdPend = stdPendingMap[l.id];
      var stdCorrCnt = Array.isArray(l.correctionHistory) ? l.correctionHistory.length : 0;
      var actHtml = stdCanEdit
        ? '<div style="display:flex; gap:5px; justify-content:flex-end; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-primary btn-xs" data-action="ws-ledger-edit" data-ledger-type="standard" data-record-id="' + esc(l.id) + '">✎ Edit</button>' +
            '<button type="button" class="btn-ghost btn-xs danger-text" data-action="ws-delete-log" data-log-id="' + esc(l.id) + '">Remove</button>' +
          '</div>'
        : '<button type="button" class="btn ' + (stdPend ? 'btn-secondary' : 'btn-primary') + ' btn-xs" data-action="ws-ledger-request-edit" data-ledger-type="standard" data-record-id="' + esc(l.id) + '">' + (stdPend ? '⏳ Pending' : '📝 Request') + '</button>';
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(l.caseNumber) + '</strong>' + (stdCorrCnt > 0 ? '<div class="muted" style="font-size:10px;">✎ Edited ' + stdCorrCnt + 'x</div>' : '') + '</td>' +
        '<td>' + esc(l.municipality || '—') + '</td>' +
        '<td class="tabular">' + (Number(l.handlingSec) > 0 ? formatMmSs(l.handlingSec) : '—') + '</td>' +
        '<td><span class="status-pill ' + stCls + '">' + esc(l.status) + '</span></td>' +
        '<td class="tabular">' + esc(Solari.Time.formatTimeInZone(l.createdAt || now, tz, false)) + '</td>' +
        '<td>' + esc(l.notes || '—') + '</td>' +
        '<td style="text-align:right; white-space:nowrap;">' + actHtml + '</td>' +
      '</tr>';
    }).join('');
    return '<div data-ws-ledger-scroll="1" style="padding:12px; display:flex; flex-direction:column; gap:10px; overflow-y:auto; flex:1 1 auto;">' +
      renderCorrectionQueueBar(state, 'standard', emp) +
      '<strong style="font-size:13px;">' + esc(currentProj.client + ' · ' + currentProj.name) + ' Queue Ledger (' + logs.length + ')</strong>' +
      '<div class="table-wrap"><table><thead><tr><th>Reference #</th><th>Account / Muni</th><th>AHT</th><th>Status</th><th>Logged</th><th>Notes</th><th></th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="7" class="empty-state">No items logged yet in this workflow queue.</td></tr>') +
      '</tbody></table></div>' +
    '</div>';
  }

  function renderActiveMission(state, emp) {
    var workflows = getOperationalWorkflows();
    var currentProj = workflows.find(function (w) { return w.id === wsUi.selectedWfId; }) || workflows[0] || { id: 'ipermit-invoice', client: 'iPermit', name: 'Invoice' };
    var isInv = currentProj.id === 'ipermit-invoice';
    var isFinalInsp = currentProj.id === 'ipermit-final-inspection';
    var isPermitApp = currentProj.id === 'ipermit-permit-application';
    var isFiOutbound = isFinalInsp && wsUi.fiSubWorkflow === 'outbound';
    if (isFiOutbound && Solari.Views.ArsOutbound && Solari.Views.ArsOutbound.render) {
      return Solari.Views.ArsOutbound.render(state, emp, currentProj);
    }
    var paLockedDate = Solari.Time.getDateKeyInZone(Solari.Time.now(), 'America/Los_Angeles');
    var tz = state.selectedTimezone || (emp && emp.timezone) || 'America/Los_Angeles';
    var todayUs = getUsTodayDate(tz);
    var elapsedSec = getAhtElapsedSec();
    var shortInst = String(wsUi.instanceId || '').slice(-8).toUpperCase();
    var todayDone = getTodayCompletedCount(state, emp, currentProj.id, tz);
    var batchCount = Math.max(0, todayDone - (wsUi.batchBaseline || 0));

    var portals = getPortalsForWorkflow(currentProj.id);
    if (!wsUi.activePortalUrl || !portals.some(function (p) { return p.url === wsUi.activePortalUrl; })) {
      wsUi.activePortalUrl = (portals[0] && portals[0].url) || '';
    }

    var sopInfo = resolveActiveSopCheatSheet(state, currentProj);
    var sopSteps = sopInfo.steps;

    var portalLinksHtml = portals.map(function (p) {
      var activeP = wsUi.activePortalUrl === p.url;
      return '<button type="button" class="btn ' + (activeP ? 'btn-emerald' : 'btn-secondary') + ' btn-xs" data-action="ws-mc-switch-portal" data-url="' + esc(p.url) + '" title="' + esc(p.note) + '">↗ ' + esc(p.shortLabel || p.label) + '</button>';
    }).join('');

    var rightPortalBtns = portals.map(function (p) {
      var activeP = wsUi.activePortalUrl === p.url;
      return '<button type="button" class="btn ' + (activeP ? 'btn-emerald' : 'btn-secondary') + ' btn-xs" data-action="ws-mc-switch-portal" data-url="' + esc(p.url) + '">↗ ' + esc(p.shortLabel || p.label) + '</button>';
    }).join('');

    var sopQuickHtml = sopSteps.map(function (st, i) {
      var cleaned = String(st).replace(/^\d+\.\s*/, '');
      return '<div><strong>' + (i + 1) + '.</strong> ' + esc(cleaned) + '</div>';
    }).join('');

    var openShift = Solari.Store.getOpenShift(emp.id);
    var activeSeg = openShift && openShift.segments && openShift.segments.length ? openShift.segments[openShift.segments.length - 1] : null;
    var isClockedHere = Boolean(activeSeg && activeSeg.projectId === currentProj.id);

    var uniqueCompanies = {};
    (state.invoicingTracker || []).forEach(function (r) { if (r && r.company) uniqueCompanies[r.company] = true; });
    var companyOptions = Object.keys(uniqueCompanies).sort().map(function (c) { return '<option value="' + esc(c) + '"></option>'; }).join('');

    var fiAllCaJobs = isFiOutbound
      ? (state.fiOutboundQueue || []).filter(function (j) {
          if (!j || !j.jobNumber) return false;
          if (Solari.Store && Solari.Store.isExcludedRiversideRow && Solari.Store.isExcludedRiversideRow(j)) return false;
          if (Number(j.completedAt) > 0 || Boolean(j.completedById)) return false;
          return !Solari.Store.isCaliforniaAssignedCityRow || Solari.Store.isCaliforniaAssignedCityRow(j.streetAddress, j.assignedCity);
        })
      : [];
    var fiObQueuedTotal = isFiOutbound
      ? fiAllCaJobs.filter(function (j) { return Number(j.numberOfCalls || 0) === 0 && (String(j.queueStatus || 'Queued') === 'Queued' || j.queueStatus === 'In Progress'); }).length
      : (state.fiOutboundQueue || []).filter(function (j) {
          if (!j || !j.jobNumber) return false;
          if (Solari.Store && Solari.Store.isExcludedRiversideRow && Solari.Store.isExcludedRiversideRow(j)) return false;
          if (Number(j.completedAt) > 0 || Boolean(j.completedById)) return false;
          return Number(j.numberOfCalls || 0) === 0 && (String(j.queueStatus || 'Queued') === 'Queued' || j.queueStatus === 'In Progress');
        }).length;
    var fiObFiltered = isFiOutbound ? getFilteredFiOutboundQueue(state, emp) : [];
    var fiActiveJob = null;
    if (isFiOutbound) {
      if (wsUi.fiObActiveJobId) {
        fiActiveJob = fiAllCaJobs.find(function (j) { return j && j.id === wsUi.fiObActiveJobId; }) || null;
      }
      if (!fiActiveJob) {
        fiActiveJob = fiAllCaJobs.find(function (j) { return j && j.queueStatus === 'In Progress' && j.claimedById === emp.id; }) || null;
      }
      if (fiActiveJob) wsUi.fiObActiveJobId = fiActiveJob.id;
    }

    var fiOutboundFormHtml = '';
    if (isFiOutbound) {
      var cityMap = {};
      fiAllCaJobs.forEach(function (j) {
        if (!j || !j.assignedCity) return;
        var stOk = wsUi.fiObStatus === 'All'
          ? true
          : (wsUi.fiObStatus === 'Completed'
              ? (Number(j.numberOfCalls || 0) > 0 || (j.queueStatus !== 'Queued' && j.queueStatus !== 'In Progress'))
              : (Number(j.numberOfCalls || 0) === 0 && (j.queueStatus === 'Queued' || j.queueStatus === 'In Progress')));
        if (!cityMap[j.assignedCity]) cityMap[j.assignedCity] = 0;
        if (stOk) cityMap[j.assignedCity]++;
      });
      var cityOptsHtml = '<option value="All"' + (wsUi.fiObCity === 'All' ? ' selected' : '') + '>All CA Cities (' + fiObFiltered.length + ')</option>' +
        Object.keys(cityMap).filter(function (c) { return cityMap[c] > 0 || c === wsUi.fiObCity; }).sort().map(function (c) {
          return '<option value="' + esc(c) + '"' + (wsUi.fiObCity === c ? ' selected' : '') + '>' + esc(c) + ' (' + cityMap[c] + ')</option>';
        }).join('');
      var statusOptsHtml = ['Queued:Queued (0 Calls)', 'My Active:My Active', 'Completed:Called / Done', 'All:All CA Rows'].map(function (pair) {
        var pts = pair.split(':');
        return '<option value="' + esc(pts[0]) + '"' + (wsUi.fiObStatus === pts[0] ? ' selected' : '') + '>' + esc(pts[1]) + '</option>';
      }).join('');

      var activeCardHtml = '';
      if (fiActiveJob) {
        var pCls = String(fiActiveJob.permitStatus || '').toLowerCase() === 'completed' ? 'status-in' : 'status-break';
        var hCls = !fiActiveJob.hersStatus ? '' : (/completed|cancelled/i.test(fiActiveJob.hersStatus) ? 'status-in' : 'status-late');
        var rawLastNote = String(fiActiveJob.lastNote || '').trim();
        var notePreview = wsUi.fiObNoteExpanded || rawLastNote.length <= 130 ? rawLastNote : (rawLastNote.slice(0, 130) + '...');
        activeCardHtml =
          '<div class="fi-ob-card" data-fi-ob-active-job-id="' + esc(fiActiveJob.id) + '">' +
            '<div class="fi-ob-card-top">' +
              '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                '<span class="fi-ob-job-num tabular">Job #' + esc(fiActiveJob.jobNumber) + '</span>' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ob-copy" data-copy-val="' + esc(fiActiveJob.jobNumber) + '">Copy #</button>' +
                '<span class="status-pill status-billable" style="font-size:10.5px;">' + esc(fiActiveJob.assignedCity) + (fiActiveJob.cityType ? (' · ' + esc(fiActiveJob.cityType)) : '') + '</span>' +
                '<span class="status-pill status-out tabular" style="font-size:10.5px;">Calls: ' + Number(fiActiveJob.numberOfCalls || 0) + '</span>' +
              '</div>' +
              '<div style="display:flex; gap:6px; align-items:center;">' +
                (fiActiveJob.claimedByName ? '<span class="muted" style="font-size:11px;">Claimed: <strong>' + esc(fiActiveJob.claimedByName) + '</strong></span>' : '') +
                '<button type="button" class="btn-ghost btn-xs" data-action="ws-fi-ob-release" data-job-id="' + esc(fiActiveJob.id) + '">Release</button>' +
              '</div>' +
            '</div>' +
            '<div class="fi-ob-info-grid">' +
              '<div><span class="muted">Homeowner:</span> <strong>' + esc(fiActiveJob.homeowner || '—') + '</strong></div>' +
              '<div><span class="muted">Job Type:</span> <strong>' + esc(fiActiveJob.jobType || '—') + '</strong></div>' +
              '<div style="grid-column:1/-1; display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">' +
                '<span><span class="muted">Address:</span> <strong>' + esc(fiActiveJob.streetAddress) + '</strong></span>' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ob-copy" data-copy-val="' + esc(fiActiveJob.streetAddress) + '">Copy Addr</button>' +
              '</div>' +
              '<div style="grid-column:1/-1;"><span class="muted">Company:</span> <strong>' + esc(fiActiveJob.company || '—') + '</strong></div>' +
            '</div>' +
            '<div class="fi-ob-pills">' +
              '<span class="status-pill ' + pCls + '" style="font-size:10.5px;">Permit: ' + esc(fiActiveJob.permitStatus || '—') + '</span>' +
              (fiActiveJob.hersStatus ? '<span class="status-pill ' + hCls + '" style="font-size:10.5px;">HERS: ' + esc(fiActiveJob.hersStatus) + '</span>' : '') +
              '<span class="status-pill status-out" style="font-size:10.5px;">Mail: ' + esc(fiActiveJob.mailingStatus || '—') + '</span>' +
              '<span class="status-pill status-out" style="font-size:10.5px;">Req: ' + esc(fiActiveJob.requirement || 'Standard') + '</span>' +
              (fiActiveJob.permitExpiredDate ? '<span class="status-pill status-out tabular" style="font-size:10.5px;">Exp: ' + esc(fiActiveJob.permitExpiredDate) + '</span>' : '') +
              (fiActiveJob.tagName ? '<span class="status-pill status-break" style="font-size:10.5px;">Tag: ' + esc(fiActiveJob.tagName) + '</span>' : '') +
              (fiActiveJob.duplicateOf ? '<span class="status-pill status-late tabular" style="font-size:10.5px;">Dup of #' + esc(fiActiveJob.duplicateOf) + '</span>' : '') +
            '</div>' +
            (rawLastNote
              ? '<div class="fi-ob-note-box">' +
                  '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:2px;">' +
                    '<strong style="font-size:10.5px;">LAST NOTE' + (fiActiveJob.lastNoteDate ? (' (' + esc(fiActiveJob.lastNoteDate) + ')') : '') + '</strong>' +
                    (rawLastNote.length > 130
                      ? '<button type="button" class="btn-ghost btn-xs" data-action="ws-fi-ob-toggle-note">' + (wsUi.fiObNoteExpanded ? 'Collapse ▴' : 'Expand ▾') + '</button>'
                      : '') +
                  '</div>' +
                  '<div style="white-space:pre-line;">' + esc(notePreview) + '</div>' +
                '</div>'
              : '') +
            '<div class="grid-2" style="gap:8px; padding-top:4px; border-top:1px dashed var(--border);">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-ob-date">Scheduled / Callback Date</label><input id="ws-fi-ob-date" class="input" type="date" value="' + esc(fiActiveJob.scheduledDate || '') + '" /></div>' +
              '<div class="form-group" style="margin:0; display:flex; flex-direction:column; justify-content:flex-end;"><label class="checkbox-pill"><input id="ws-fi-ob-sms" type="checkbox"' + (fiActiveJob.textlineSent ? ' checked' : '') + ' /><span>Textline SMS Sent ✓</span></label></div>' +
              '<div class="form-group" style="margin:0; grid-column:1/-1;"><label class="form-label" for="ws-fi-ob-note">Short Call / Confirmation Note</label><input id="ws-fi-ob-note" class="input" type="text" value="' + esc(fiActiveJob.callNote || '') + '" placeholder="Confirmation #, callback time, or hold reason..." /></div>' +
            '</div>' +
          '</div>';
      } else {
        activeCardHtml =
          '<div class="fi-ob-card" style="align-items:center; text-align:center; padding:18px 14px;">' +
            '<div style="font-weight:700; font-size:13.5px;">Ready for Next ARS Outbound Call (' + fiObFiltered.length + ' in filter)</div>' +
            '<div class="muted" style="font-size:11.5px;">Click Claim Next to pull the next 0-call job and copy its Job # into iPermit Pro &amp; RingCentral.</div>' +
            '<button type="button" class="btn btn-primary btn-sm" data-action="ws-fi-ob-claim-next">⚡ Claim Next Job (0 Calls) &rarr;</button>' +
          '</div>';
      }

      var miniQueueRows = fiObFiltered.slice(0, 6).map(function (j) {
        var isMe = fiActiveJob && fiActiveJob.id === j.id;
        return '<tr' + (isMe ? ' style="background:#eff6ff;"' : '') + '>' +
          '<td class="tabular"><strong>' + esc(j.jobNumber) + '</strong></td>' +
          '<td>' + esc(j.assignedCity) + '</td>' +
          '<td>' + esc(j.homeowner || '—') + '</td>' +
          '<td>' + esc(j.jobType || '—') + '</td>' +
          '<td style="text-align:right;"><button type="button" class="btn ' + (isMe ? 'btn-emerald' : 'btn-secondary') + ' btn-xs" data-action="ws-fi-ob-claim" data-job-id="' + esc(j.id) + '">' + (isMe ? 'Active' : 'Call') + '</button></td>' +
        '</tr>';
      }).join('');

      fiOutboundFormHtml =
        '<div style="display:flex; flex-direction:column; gap:9px;">' +
          '<div class="fi-ob-bar">' +
            '<select id="ws-fi-ob-city" class="select" style="width:auto; max-width:210px; padding:4px 7px; font-size:11.5px;" aria-label="CA Assigned City">' + cityOptsHtml + '</select>' +
            '<select id="ws-fi-ob-status" class="select" style="width:auto; padding:4px 7px; font-size:11.5px;" aria-label="Queue Status">' + statusOptsHtml + '</select>' +
            '<input id="ws-fi-ob-search" class="input" type="search" style="flex:1 1 130px; min-width:120px; padding:4px 8px; font-size:11.5px;" placeholder="Job #, homeowner, city..." value="' + esc(wsUi.fiObSearch || '') + '" autocomplete="off" />' +
            '<button type="button" class="btn btn-primary btn-xs" data-action="ws-fi-ob-claim-next">⚡ Claim Next</button>' +
            '<label class="btn btn-secondary btn-xs" style="cursor:pointer; margin:0;">📥 CSV<input id="ws-fi-ob-csv-file" type="file" accept=".csv" hidden /></label>' +
          '</div>' +
          activeCardHtml +
          '<div style="border:1px solid var(--border); border-radius:8px; overflow:hidden;">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; padding:6px 10px; background:var(--surface-subtle); border-bottom:1px solid var(--border); font-size:11.5px;">' +
              '<strong>Up Next in Filter (' + fiObFiltered.length + ')</strong>' +
              '<button type="button" class="btn-ghost btn-xs" data-action="ws-mc-view-ledger">Full Queue Table &rarr;</button>' +
            '</div>' +
            '<div class="table-wrap" style="max-height:175px; overflow-y:auto;">' +
              '<table><thead><tr><th>Job #</th><th>Assigned City</th><th>Homeowner</th><th>Type</th><th></th></tr></thead>' +
              '<tbody>' + (miniQueueRows || '<tr><td colspan="5" class="empty-state">No jobs match filter.</td></tr>') + '</tbody></table>' +
            '</div>' +
          '</div>' +
        '</div>';
    }

    var fiTagsCatalog = (Solari.Fi02Data && Array.isArray(Solari.Fi02Data.FI_TAGS)) ? Solari.Fi02Data.FI_TAGS : [];
    var fiDispositionsCatalog = (Solari.Fi02Data && Array.isArray(Solari.Fi02Data.FI_DISPOSITIONS)) ? Solari.Fi02Data.FI_DISPOSITIONS : [];
    var fiUnresolvedFollowUps = (isFinalInsp && !isFiOutbound)
      ? (state.workspaceLogs || []).filter(function (l) {
          return l && l.workflowId === 'ipermit-final-inspection' && l.needsFollowUp && !l.followUpResolved && emp && l.employeeId === emp.id;
        })
      : [];
    var todayPt = (Solari.Time && Solari.Time.getDateKeyInZone)
      ? Solari.Time.getDateKeyInZone(Solari.Time.now(), 'America/Los_Angeles')
      : todayUs;
    var fiOverdueCount = fiUnresolvedFollowUps.filter(function (l) { return !l.followUpDueDate || l.followUpDueDate <= todayPt; }).length;
    var fiUpcomingCount = fiUnresolvedFollowUps.length - fiOverdueCount;
    var fiEditingLog = (isFinalInsp && !isFiOutbound && wsUi.fiEditingLogId)
      ? (state.workspaceLogs || []).find(function (l) { return l && l.id === wsUi.fiEditingLogId; }) || null
      : null;
    var fiLockedDisplayDate = (fiEditingLog && fiEditingLog.lockedDate) ? fiEditingLog.lockedDate : todayPt;
    var fiMin7Date = (Solari.Time && Solari.Time.shiftDateKey && /^\d{4}-\d{2}-\d{2}$/.test(todayPt)) ? Solari.Time.shiftDateKey(todayPt, 7) : '';
    var fiCompliance = (isFinalInsp && !isFiOutbound) ? buildFiComplianceSignals(todayPt) : { matchedCity: null, items: [] };

    var fiAlertsHtml = '';
    if (isFinalInsp && !isFiOutbound) {
      var fuRowsHtml = fiUnresolvedFollowUps.slice(0, 4).map(function (l) {
        var isDue = !l.followUpDueDate || l.followUpDueDate <= todayPt;
        return '<div class="fi-alert-row' + (isDue ? ' is-overdue' : '') + '">' +
          '<div style="min-width:0; flex:1;">' +
            '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
              '<strong class="tabular">Job #' + esc(l.jobNumber || l.caseNumber) + '</strong>' +
              '<span class="status-pill ' + (isDue ? 'status-late' : 'status-break') + '" style="font-size:10px; padding:1px 6px;">' + (isDue ? 'DUE / OVERDUE' : ('Due ' + esc(l.followUpDueDate))) + '</span>' +
              '<span style="font-size:11.5px; font-weight:600;">' + esc(l.homeownerName || 'Homeowner') + '</span>' +
              '<span class="muted" style="font-size:11px;">· ' + esc(l.disposition || l.status) + '</span>' +
            '</div>' +
            '<div style="font-size:11px; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' +
              esc(l.address || '') + ((l.tags && l.tags.length) ? (' · Tags: ' + esc(l.tags.join(', '))) : '') +
            '</div>' +
          '</div>' +
          '<div style="display:flex; gap:5px; flex-shrink:0;">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-load-log" data-log-id="' + esc(l.id) + '">Load</button>' +
            '<button type="button" class="btn btn-emerald btn-xs" data-action="ws-fi-resolve-followup" data-log-id="' + esc(l.id) + '">✓ Resolve</button>' +
          '</div>' +
        '</div>';
      }).join('');

      fiAlertsHtml = '<div class="fi-alert-strip" id="ws-fi-followup-alerts">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
          '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<strong style="font-size:12px;">🔔 Follow-Up Alerts (' + fiUnresolvedFollowUps.length + ')</strong>' +
            (fiOverdueCount > 0 ? '<span class="status-pill status-late tabular" style="font-size:10px;">' + fiOverdueCount + ' Overdue / Due Today</span>' : '') +
            (fiUpcomingCount > 0 ? '<span class="status-pill status-break tabular" style="font-size:10px;">' + fiUpcomingCount + ' Upcoming</span>' : '') +
            (!fiUnresolvedFollowUps.length ? '<span class="status-pill status-in" style="font-size:10px;">All Clear</span>' : '') +
          '</div>' +
          '<div style="display:flex; gap:6px;">' +
            (fiUnresolvedFollowUps.length > 0 ? '<button type="button" class="btn-ghost btn-xs" data-action="ws-fi-toggle-followups">' + (wsUi.fiFollowUpExpanded ? 'Hide ▴' : 'Show ▾') + '</button>' : '') +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-open-followup-modal">📋 Follow-Up Ledger</button>' +
          '</div>' +
        '</div>' +
        (wsUi.fiFollowUpExpanded && fuRowsHtml ? ('<div style="display:flex; flex-direction:column; gap:5px; margin-top:6px;">' + fuRowsHtml + '</div>') : '') +
      '</div>';
    }

    var fiFormHtml = '';
    if (isFinalInsp && !isFiOutbound) {
      var curDispVal = fiEditingLog ? (fiEditingLog.disposition || fiEditingLog.status || 'Final Scheduled') : (wsUi.fiDraftDisposition || 'Final Scheduled');
      var curConfVal = fiEditingLog ? (fiEditingLog.confirmationMethod || 'TEXT CONF - PHONE NUMBER') : (wsUi.fiDraftConfirmation || 'TEXT CONF - PHONE NUMBER');
      var curFuDateVal = fiEditingLog ? (fiEditingLog.followUpDueDate || '') : (wsUi.fiDraftFollowUpDate || '');
      var curLadderVal = fiEditingLog ? (fiEditingLog.ladder || 'No Ladder Needed') : (wsUi.fiDraftLadder || 'No Ladder Needed');
      var curInspReqVal = fiEditingLog ? (fiEditingLog.inspectorRequired || 'Standard (No Tech)') : 'Standard (No Tech)';
      var curPermStVal = fiEditingLog ? (fiEditingLog.permitStatus || 'On Hand (Ready)') : (wsUi.fiDraftPermitStatus || 'On Hand (Ready)');
      var curJobSrcVal = fiEditingLog ? (fiEditingLog.jobSource || 'Phone Call') : (wsUi.fiDraftJobSource || 'Phone Call');
      var curInspTypeVal = fiEditingLog ? (fiEditingLog.inspectionType || 'Electrical') : (wsUi.fiDraftInspectionType || 'Electrical');
      var curSchedChanVal = fiEditingLog ? (fiEditingLog.schedulingChannel || 'Portal Scheduling') : (wsUi.fiDraftSchedulingChannel || 'Portal Scheduling');
      var curTplKey = fiEditingLog ? (fiEditingLog.summaryTemplate || wsUi.fiDraftTemplateKey || 'phone-call') : (wsUi.fiDraftTemplateKey || 'phone-call');
      var fiConfirmationsCatalog = (Solari.Fi02Data && Array.isArray(Solari.Fi02Data.FI_CONFIRMATIONS))
        ? Solari.Fi02Data.FI_CONFIRMATIONS
        : [
            { value: 'TEXT CONF - PHONE NUMBER', label: 'TEXT CONF - PHONE NUMBER' },
            { value: 'EMAIL CONF - EMAIL ADDRESS', label: 'EMAIL CONF - EMAIL ADDRESS' }
          ];
      var autoSummaryDefault = buildFiTemplateNotes(curTplKey, {
        homeownerName: fiEditingLog ? (fiEditingLog.homeownerName || '') : '',
        address: fiEditingLog ? (fiEditingLog.address || '') : (wsUi.fiDraftAddress || ''),
        phoneNumber: fiEditingLog ? (fiEditingLog.phoneNumber || '') : '',
        email: fiEditingLog ? (fiEditingLog.email || '') : '',
        inspectionType: curInspTypeVal,
        preferredDate: fiEditingLog ? (fiEditingLog.preferredDate || '') : (wsUi.fiDraftPrefDate || ''),
        backupDate: fiEditingLog ? (fiEditingLog.backupDate || '') : (wsUi.fiDraftBackupDate || ''),
        followUpDueDate: curFuDateVal,
        confirmationMethod: curConfVal,
        schedulingChannel: curSchedChanVal,
        permitStatus: curPermStVal,
        ladder: curLadderVal,
        gateCode: fiEditingLog ? (fiEditingLog.gateCode || '') : ''
      }, fiCompliance.matchedCity);
      var curSummaryNotesVal = wsUi.fiSummaryNotesEdited
        ? (wsUi.fiDraftSummaryNotes || '')
        : (fiEditingLog && fiEditingLog.summaryNotes ? fiEditingLog.summaryNotes : (wsUi.fiDraftSummaryNotes || autoSummaryDefault));
      var selectedTagArr = wsUi.fiSelectedTags || [];
      var tagQuery = String(wsUi.fiTagSearch || '').trim().toLowerCase();
      var fiSecActive = wsUi.fiActiveSection || 'ho';
      var fiFocusedMode = wsUi.fiViewMode !== 'all';
      var hoDone = Boolean((fiEditingLog ? (fiEditingLog.homeownerName || '') : '') && (fiEditingLog ? (fiEditingLog.address || '') : (wsUi.fiDraftAddress || '')));
      var detDone = Boolean((fiEditingLog ? (fiEditingLog.preferredDate || fiEditingLog.permitNumber) : (wsUi.fiDraftPrefDate || '')) && curDispVal);
      var unfilledPhCount = countUnfilledFiPlaceholders(curSummaryNotesVal);
      var sumDone = Boolean(String(curSummaryNotesVal || '').trim()) && unfilledPhCount === 0;

      var selectedTagsChipsHtml = '<div id="ws-fi-selected-tags-bar" class="fi-selected-tags-bar"' + (selectedTagArr.length ? '' : ' style="display:none;"') + '>' +
        '<span class="fi-tag-group-lbl">Selected (' + selectedTagArr.length + '):</span>' +
        selectedTagArr.map(function (tid) {
          return '<button type="button" class="fi-tag-pill active is-pinned" data-action="ws-fi-toggle-tag" data-tag="' + esc(tid) + '" title="Remove tag">' + esc(tid) + ' ×</button>';
        }).join('') +
      '</div>';

      var quickTagPillsHtml = FI_QUICK_TAGS.map(function (qt) {
        var isAct = selectedTagArr.indexOf(qt) !== -1;
        return '<button type="button" class="fi-tag-pill fi-quick-tag' + (isAct ? ' active' : '') + '" data-action="ws-fi-toggle-tag" data-tag="' + esc(qt) + '">' +
          (isAct ? '✓ ' : '+ ') + esc(qt) +
        '</button>';
      }).join('');

      var matchingCatalogTags = fiTagsCatalog.filter(function (tg) {
        if (!tagQuery) return Boolean(wsUi.fiShowAllTags);
        return String(tg.label || tg.id || '').toLowerCase().indexOf(tagQuery) !== -1;
      });
      var tagPillsHtml = matchingCatalogTags.map(function (tg) {
        var activeTag = selectedTagArr.indexOf(tg.id) !== -1;
        return '<button type="button" class="fi-tag-pill' + (activeTag ? ' active' : '') + '" data-action="ws-fi-toggle-tag" data-tag="' + esc(tg.id) + '">' +
          (activeTag ? '✓ ' : '+ ') + esc(tg.label) +
        '</button>';
      }).join('');
      var showTrayNow = Boolean(tagQuery || wsUi.fiShowAllTags);

      var complianceBoxHtml = fiCompliance.items.length
        ? '<div class="fi-compliance-box" id="ws-fi-compliance-alerts">' +
            fiCompliance.items.map(function (ci) {
              return '<div class="fi-comp-line is-' + esc(ci.level) + '">' + esc(ci.text) + '</div>';
            }).join('') +
          '</div>'
        : '<div id="ws-fi-compliance-alerts" style="display:none;"></div>';

      var placeholderBadgeHtml = unfilledPhCount > 0
        ? '<span id="ws-fi-placeholder-badge" class="fi-placeholder-badge is-unfilled">⚠ Unfilled placeholders (' + unfilledPhCount + ')</span>'
        : '<span id="ws-fi-placeholder-badge" class="fi-placeholder-badge is-ready">✓ All fields filled</span>';

      fiFormHtml = '<form id="form-ws-fi" class="fi-streamlined-form" novalidate>' +
        '<datalist id="ws-fi-sys-loc-list">' +
          '<option value="Attic"></option><option value="Roof"></option><option value="Garage"></option><option value="Garage Closet"></option><option value="Exterior Side Yard"></option><option value="Crawlspace"></option><option value="Utility Room"></option>' +
        '</datalist>' +
        '<div class="fi-section-card fi-step-panel' + (fiFocusedMode && fiSecActive !== 'ho' ? ' fi-sec-hidden' : '') + '" id="ws-fi-sec-ho" data-fi-section="ho">' +
          '<div class="fi-step-head"><span>1. H/O Info</span><span class="muted" style="font-size:11px; font-weight:500;">Homeowner contact &amp; property address (NA allowed)</span></div>' +
          '<div class="fi-section-body">' +
            (fiEditingLog
              ? '<div style="padding:6px 10px; border-radius:7px; background:#eff6ff; border:1px solid #bfdbfe; font-size:11.5px; color:#1e3a8a; display:flex; justify-content:space-between; align-items:center; gap:6px;">' +
                  '<span>Editing follow-up record: <strong>Job #' + esc(fiEditingLog.jobNumber || fiEditingLog.caseNumber) + '</strong> (Locked Date: <strong>' + esc(fiLockedDisplayDate) + '</strong>)</span>' +
                  '<button type="button" class="btn-ghost btn-xs" data-action="ws-fi-clear-edit">New Job</button>' +
                '</div>'
              : '') +
            '<div class="grid-2" style="gap:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-name">Name (Homeowner) *</label><input id="ws-fi-name" class="input" type="text" value="' + esc(fiEditingLog ? (fiEditingLog.homeownerName || '') : '') + '" placeholder="Full homeowner name (or NA)" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-email">Email (Confirmation / Docs)</label><input id="ws-fi-email" class="input" type="text" inputmode="email" value="' + esc(fiEditingLog ? (fiEditingLog.email || '') : '') + '" placeholder="homeowner@email.com (or NA)" /></div>' +
            '</div>' +
            '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-address">Address *</label><input id="ws-fi-address" class="input" type="text" value="' + esc(fiEditingLog ? (fiEditingLog.address || '') : (wsUi.fiDraftAddress || '')) + '" placeholder="Street, City, State (or NA)" /></div>' +
          '</div>' +
        '</div>' +
        '<div class="fi-section-card fi-step-panel' + (fiFocusedMode && fiSecActive !== 'details' ? ' fi-sec-hidden' : '') + '" id="ws-fi-sec-details" data-fi-section="details">' +
          '<div class="fi-step-head"><span>2. Inspection &amp; Tags</span><span class="muted" style="font-size:11px; font-weight:500;">Scheduling, disposition, smart tags &amp; QA</span></div>' +
          '<div class="fi-section-body">' +
            '<div class="grid-3" style="gap:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-job-source">Job Source</label>' +
                '<select id="ws-fi-job-source" class="select">' +
                  ['Phone Call', 'Email', 'Jotform'].map(function (opt) {
                    return '<option value="' + esc(opt) + '"' + (curJobSrcVal === opt ? ' selected' : '') + '>' + esc(opt) + '</option>';
                  }).join('') +
                '</select>' +
              '</div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-insp-type">Inspection Type</label>' +
                '<select id="ws-fi-insp-type" class="select">' +
                  (function () {
                    var baseTypes = ['Electrical', 'Mechanical', 'Plumbing'];
                    var optsList = (curInspTypeVal && baseTypes.indexOf(curInspTypeVal) === -1)
                      ? baseTypes.concat([curInspTypeVal])
                      : baseTypes;
                    return optsList.map(function (opt) {
                      return '<option value="' + esc(opt) + '"' + (curInspTypeVal === opt ? ' selected' : '') + '>' + esc(opt) + '</option>';
                    }).join('');
                  })() +
                '</select>' +
              '</div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-sched-channel">Scheduling Channel</label>' +
                '<select id="ws-fi-sched-channel" class="select">' +
                  ['Portal Scheduling', 'Phone Scheduling', 'Email', 'Voicemail'].map(function (opt) {
                    return '<option value="' + esc(opt) + '"' + (curSchedChanVal === opt ? ' selected' : '') + '>' + esc(opt) + '</option>';
                  }).join('') +
                '</select>' +
              '</div>' +
            '</div>' +
            '<div class="grid-2" style="gap:8px;">' +
              '<div class="form-group" style="margin:0;"><div style="display:flex; justify-content:space-between; align-items:center;"><label class="form-label" for="ws-fi-pref-date">Preferred Date (1st H/O Availability)</label><span style="font-size:10px; color:var(--text-muted);">+7d min: ' + esc(fiMin7Date) + '</span></div><input id="ws-fi-pref-date" class="input tabular" type="date" value="' + esc(fiEditingLog ? (fiEditingLog.preferredDate || '') : (wsUi.fiDraftPrefDate || '')) + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-backup-date">Backup Date (2nd H/O Availability)</label><input id="ws-fi-backup-date" class="input tabular" type="date" value="' + esc(fiEditingLog ? (fiEditingLog.backupDate || '') : (wsUi.fiDraftBackupDate || '')) + '" title="Second availability date of the Homeowner for inspection (not a reminder date)" /></div>' +
            '</div>' +
            '<div class="grid-2" style="gap:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-ladder">Ladder</label>' +
                '<select id="ws-fi-ladder" class="select">' +
                  ['No Ladder Needed', 'Homeowner Ladder', 'Contractor Ladder', 'iPermit-Provided Ladder (Email Robert Magana)'].map(function (opt) {
                    return '<option value="' + esc(opt) + '"' + (curLadderVal === opt ? ' selected' : '') + '>' + esc(opt) + '</option>';
                  }).join('') +
                '</select>' +
              '</div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-sys-loc">System Location</label><input id="ws-fi-sys-loc" class="input" list="ws-fi-sys-loc-list" type="text" value="' + esc(fiEditingLog ? (fiEditingLog.systemLocation || '') : '') + '" placeholder="Attic, Garage, Exterior Wall, Roof..." /></div>' +
            '</div>' +
            '<div class="grid-2" style="gap:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-gate-code">Gate code / Access / Pets</label><input id="ws-fi-gate-code" class="input" type="text" value="' + esc(fiEditingLog ? (fiEditingLog.gateCode || '') : '') + '" placeholder="e.g., #4021, unlocked side yard, dog indoors" /></div>' +
              '<div class="form-group" style="margin:0;">' +
                '<div style="display:flex; justify-content:space-between; align-items:center;"><label class="form-label" for="ws-fi-inspector-req">Inspector required</label>' +
                  (wsUi.fiLastInspectorSyncAt ? '<span class="fi-readonly-badge" id="ws-fi-insp-sync-badge">✓ Synced</span>' : '') +
                '</div>' +
                '<select id="ws-fi-inspector-req" class="select">' +
                  ['Standard (No Tech)', 'Contractor Tech On-Site', 'HCD Direct (Mobile Home)', 'Palm Desert Virtual (Christian)', 'Riverside Self-Cert Check (Robert/Mike)', 'Out-of-State Coordinator'].map(function (opt) {
                    return '<option value="' + esc(opt) + '"' + (curInspReqVal === opt ? ' selected' : '') + '>' + esc(opt) + '</option>';
                  }).join('') +
                '</select>' +
              '</div>' +
            '</div>' +
            '<div class="grid-2" style="gap:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-permit">Permit #</label><input id="ws-fi-permit" class="input tabular" type="text" value="' + esc(fiEditingLog ? (fiEditingLog.permitNumber || '') : '') + '" placeholder="e.g., LEX-MCH-4410" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-permit-status">Permit Readiness</label>' +
                '<select id="ws-fi-permit-status" class="select">' +
                  ['On Hand (Ready)', 'Online PDF Sent', 'OG Physical Required', 'Needs Mailing', 'Lost OG — Duplicate Needed', 'Expired / Hold / Unpaid Fee'].map(function (opt) {
                    return '<option value="' + esc(opt) + '"' + (curPermStVal === opt ? ' selected' : '') + '>' + esc(opt) + '</option>';
                  }).join('') +
                '</select>' +
              '</div>' +
            '</div>' +
            '<div class="grid-3" style="gap:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-disposition">Disposition *</label>' +
                '<select id="ws-fi-disposition" class="select">' +
                  fiDispositionsCatalog.map(function (d) {
                    return '<option value="' + esc(d.value) + '"' + (curDispVal === d.value ? ' selected' : '') + '>' + esc(d.label) + '</option>';
                  }).join('') +
                '</select>' +
              '</div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-confirmation">Confirmation *</label>' +
                '<select id="ws-fi-confirmation" class="select">' +
                  fiConfirmationsCatalog.map(function (c) {
                    return '<option value="' + esc(c.value) + '"' + (curConfVal === c.value ? ' selected' : '') + '>' + esc(c.label) + '</option>';
                  }).join('') +
                '</select>' +
              '</div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-fi-followup-date">Follow-Up Due Date' + (curDispVal === 'Future Date' ? ' (Future Date Reminder *)' : ' (Reminder)') + '</label><input id="ws-fi-followup-date" class="input tabular" type="date" value="' + esc(curFuDateVal) + '" title="Reminder date for follow-up alerts and Future Date jobs" /></div>' +
            '</div>' +
            '<div class="fi-tag-smart" id="ws-fi-smart-tags">' +
              '<div class="fi-tag-smart-head">' +
                '<label class="form-label" for="ws-fi-tag-search" style="margin:0;">Smart Job Tagging <span class="muted" style="font-weight:500;">(' + selectedTagArr.length + ' selected · ' + fiTagsCatalog.length + ' tags)</span></label>' +
                '<div class="fi-tag-search-row">' +
                  '<input id="ws-fi-tag-search" class="input" type="search" value="' + esc(wsUi.fiTagSearch || '') + '" placeholder="Type to filter all ' + fiTagsCatalog.length + ' tags..." />' +
                  '<button type="button" class="btn btn-secondary btn-xs" id="ws-fi-toggle-all-tags-btn" data-action="ws-fi-toggle-all-tags">' + (wsUi.fiShowAllTags ? 'Hide All ▴' : ('All ' + fiTagsCatalog.length + ' ▾')) + '</button>' +
                '</div>' +
              '</div>' +
              selectedTagsChipsHtml +
              '<div class="fi-quick-tags-bar" id="ws-fi-quick-tags">' +
                '<span class="fi-tag-group-lbl">Quick Tags:</span>' +
                quickTagPillsHtml +
              '</div>' +
              '<div id="ws-fi-tag-tray" class="fi-tag-tray-results"' + (showTrayNow ? '' : ' style="display:none;"') + '>' +
                (tagPillsHtml || '<span class="muted" style="font-size:11.5px;">No matching job tags.</span>') +
              '</div>' +
            '</div>' +
            complianceBoxHtml +
            '<div class="fi-qa-grid-4" id="ws-fi-qa-row">' +
              '<label class="checkbox-pill fi-qa-item"><input id="ws-fi-chk-proof" type="checkbox"' + (fiEditingLog && fiEditingLog.proofUploaded ? ' checked' : '') + ' /><span>Proof Uploaded First</span></label>' +
              '<label class="checkbox-pill fi-qa-item"><input id="ws-fi-chk-calllog" type="checkbox"' + (fiEditingLog && fiEditingLog.callLogVerified ? ' checked' : '') + ' /><span>3-Item Call Log</span></label>' +
              '<label class="checkbox-pill fi-qa-item"><input id="ws-fi-chk-extnotes" type="checkbox"' + (fiEditingLog && fiEditingLog.externalNotesDone ? ' checked' : '') + ' /><span>6-Item Ext Notes</span></label>' +
              '<label class="checkbox-pill fi-qa-item"><input id="ws-fi-chk-sms" type="checkbox"' + (fiEditingLog && fiEditingLog.homeownerNotified ? ' checked' : '') + ' /><span>H/O Notified Last</span></label>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="fi-section-card fi-step-panel' + (fiFocusedMode && fiSecActive !== 'summary' ? ' fi-sec-hidden' : '') + '" id="ws-fi-sec-summary" data-fi-section="summary">' +
          '<div class="fi-step-head"><span>3. Summary &amp; Copy</span>' + placeholderBadgeHtml + '</div>' +
          '<div class="fi-section-body">' +
            '<div class="fi-tpl-bar">' +
              '<label class="form-label" for="ws-fi-tpl-select" style="margin:0; font-size:11px; white-space:nowrap;">Notes Template:</label>' +
              '<select id="ws-fi-tpl-select" class="select" style="flex:1 1 200px; padding:5px 8px; font-size:12px;">' +
                '<option value="phone-call"' + (curTplKey === 'phone-call' ? ' selected' : '') + '>Template 1 — Scheduled for Phone Call</option>' +
                '<option value="future-date"' + (curTplKey === 'future-date' ? ' selected' : '') + '>Template 2 — Future Date</option>' +
              '</select>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-refill-tpl" title="Regenerate template notes from captured fields">↻ Re-Fill</button>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-copy-summary-notes">📋 Copy Notes</button>' +
            '</div>' +
            '<div class="form-group" style="margin:0;">' +
              '<label class="form-label" for="ws-fi-summary-notes">Live Auto-Filled Notes</label>' +
              '<textarea id="ws-fi-summary-notes" class="input fi-summary-textarea" rows="4" placeholder="Auto-filled notes template...">' + esc(curSummaryNotesVal) + '</textarea>' +
            '</div>' +
            '<div class="form-group" style="margin:0;">' +
              '<label class="form-label" for="ws-fi-notes">Call Log / Municipal Contact &amp; Confirmation #</label>' +
              '<input id="ws-fi-notes" class="input" type="text" value="' + esc(fiEditingLog ? (fiEditingLog.notes || '') : '') + '" placeholder="City contact, confirmation #, voicemail timestamp, or hold reason..." />' +
            '</div>' +
            '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-primary btn-xs" data-action="ws-fi-copy-inspection-summary">📋 Copy Inspection Summary</button>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-copy-card">📋 Copy Job Summary</button>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-copy-ext-notes">📝 Copy 6-Item External Notes</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</form>';
    }

    var formHtml = isInv
      ? '<form id="form-ws-inv" style="display:flex; flex-direction:column; gap:9px;">' +
          '<datalist id="ws-inv-companies">' + companyOptions + '</datalist>' +
          '<div class="form-group">' +
            '<div style="display:flex; justify-content:space-between; align-items:center;"><label class="form-label" for="ws-inv-date">Date (Tracker · Real-Time)</label><span class="mc-sticky-pill">Auto Today</span></div>' +
            '<input id="ws-inv-date" class="input tabular" type="text" value="' + esc(todayUs) + '" readonly aria-readonly="true" style="background:var(--surface-subtle); cursor:not-allowed; color:var(--text-secondary);" required />' +
          '</div>' +
          '<div class="form-group">' +
            '<div style="display:flex; justify-content:space-between; align-items:center;">' +
              '<label class="form-label" for="ws-inv-company">Company (Same-Company Batch Ready) *</label>' +
              '<label style="display:inline-flex; align-items:center; gap:4px; cursor:pointer;"><input id="ws-inv-lock-company" type="checkbox"' + (wsUi.lockCompany ? ' checked' : '') + ' /><span class="mc-sticky-pill">Sticky</span></label>' +
            '</div>' +
            '<input id="ws-inv-company" class="input" list="ws-inv-companies" type="text" value="' + esc(wsUi.lockCompany ? wsUi.lockedCompanyName : '') + '" placeholder="Type or pick company (e.g., ADEEDO (1042744))" required />' +
          '</div>' +
          '<div class="grid-2">' +
            '<div class="form-group"><label class="form-label" for="ws-inv-status">Disposition Status</label>' +
              '<select id="ws-inv-status" class="select">' +
                '<option value="Invoiced">Invoiced</option>' +
                '<option value="On Hold">On Hold</option>' +
                '<option value="Fees in Ext — Needs Review">Fees in Ext — Needs Review</option>' +
                '<option value="Pending">Pending</option>' +
              '</select>' +
            '</div>' +
            '<div class="form-group"><label class="form-label" for="ws-inv-notes">External / Production Notes</label><input id="ws-inv-notes" class="input" type="text" placeholder="Permit/Proc fee details or Jen note..." /></div>' +
          '</div>' +
          '<div class="form-group"><label class="form-label" for="ws-inv-review-note">Review Flag Note (Optional — Sent in EOD Report)</label><input id="ws-inv-review-note" class="input" type="text" placeholder="Why this Job ID needs review (e.g., missing fee approval, mismatch)..." /></div>' +
          '<div style="display:flex; flex-wrap:wrap; gap:6px; padding:8px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border); font-size:11.5px;">' +
            '<label class="checkbox-pill"><input id="ws-inv-chk-price" type="checkbox" checked /><span>Zoho Price ✓</span></label>' +
            '<label class="checkbox-pill"><input id="ws-inv-chk-email" type="checkbox" checked /><span>QBO Multi-Email ✓</span></label>' +
            '<label class="checkbox-pill"><input id="ws-inv-chk-order" type="checkbox" checked /><span>Fees Above Service ✓</span></label>' +
            '<label class="checkbox-pill"><input id="ws-inv-chk-ext" type="checkbox" /><span>Tag: fees in ext</span></label>' +
            '<label class="checkbox-pill"><input id="ws-inv-chk-jen" type="checkbox" /><span>Held for Jen Review</span></label>' +
            '<label class="checkbox-pill" style="border-color:#f59e0b; background:#fffbeb; color:#92400e;"><input id="ws-inv-chk-review" type="checkbox" /><span>&#128681; Flag Job ID for Review</span></label>' +
          '</div>' +
        '</form>'
      : (isFinalInsp ? fiFormHtml : '<form id="form-ws-log" style="display:flex; flex-direction:column; gap:9px;">' +
          '<div class="grid-2">' +
            '<div class="form-group">' +
              '<div style="display:flex; justify-content:space-between; align-items:center;">' +
                '<label class="form-label" for="ws-muni">Municipality / Account</label>' +
                '<label style="display:inline-flex; align-items:center; gap:4px; cursor:pointer;"><input id="ws-mc-lock-muni" type="checkbox"' + (wsUi.lockMuni ? ' checked' : '') + ' /><span class="mc-sticky-pill">Sticky</span></label>' +
              '</div>' +
              '<input id="ws-muni" class="input" type="text" value="' + esc(wsUi.lockMuni ? wsUi.lockedMuniName : '') + '" placeholder="e.g., City of Austin TX" />' +
            '</div>' +
            '<div class="form-group"><label class="form-label" for="ws-status">Disposition Status</label>' +
              '<select id="ws-status" class="select">' +
                '<option value="Completed">Completed</option>' +
                '<option value="Submitted">Submitted</option>' +
                '<option value="Exception / Hold">Exception / Hold</option>' +
                '<option value="Escalated">Escalated</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div class="form-group"><label class="form-label" for="ws-notes">Production Notes</label><input id="ws-notes" class="input" type="text" placeholder="Optional disposition summary or tracking #..." /></div>' +
          '<div style="display:flex; flex-wrap:wrap; gap:6px;">' +
            sopSteps.map(function (st, idx) {
              return '<label class="checkbox-pill" style="font-size:11px;"><input type="checkbox" class="ws-step-chk" checked /><span>Step ' + (idx + 1) + ' ✓</span></label>';
            }).join('') +
          '</div>' +
        '</form>');

    var paFormHtml = '';
    if (isPermitApp) {
      var paImgMeta = wsUi.paSiteImageMeta || {};
      var paPmMeta = wsUi.paPropertyMapMeta || {};
      var paAddrForGe = String(wsUi.fiDraftAddress || '').trim();
      var paGeHref = paAddrForGe ? ('https://earth.google.com/web/search/' + encodeURIComponent(paAddrForGe)) : 'https://earth.google.com/web/';
      var paSvHref = (wsUi.paSiteCoords && isFinite(wsUi.paSiteCoords.lat))
        ? ('https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=' + wsUi.paSiteCoords.lat + ',' + wsUi.paSiteCoords.lon)
        : (paAddrForGe ? ('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(paAddrForGe) + '&layer=c') : 'https://www.google.com/maps');
      var paImgPreviewHtml = wsUi.paSiteImageDataUrl
        ? '<div class="pa-img-preview-row">' +
            '<img src="' + esc(wsUi.paSiteImageDataUrl) + '" alt="Imported site image" class="pa-img-thumb" />' +
            '<div style="flex:1; min-width:0; font-size:11.5px;">' +
              '<div><strong>' + esc(paImgMeta.label || 'Google Earth / Aerial Scan') + '</strong></div>' +
              (paImgMeta.width ? '<div class="muted tabular">' + esc(paImgMeta.width + ' × ' + paImgMeta.height + ' px') + (wsUi.paSiteFtPerPx ? (' · ' + Number(wsUi.paSiteFtPerPx).toFixed(2) + ' ft/px') : '') + '</div>' : '') +
              '<div class="muted">Ready for Gemini Auto-Draw or Pages-Style Site Plan Editor.</div>' +
            '</div>' +
            '<button type="button" class="btn btn-ghost btn-xs danger-text" data-action="ws-pa-site-clear">Clear</button>' +
          '</div>'
        : '<div class="muted" style="font-size:11.5px;">No aerial scan loaded yet. Open <strong>Google Earth</strong>, paste a screenshot (<code>Ctrl+V</code>), upload a photo, or click <strong>Auto-Fetch Aerial</strong>.</div>';
      var paPmPreviewHtml = wsUi.paPropertyMapDataUrl
        ? '<div class="pa-img-preview-row">' +
            '<img src="' + esc(wsUi.paPropertyMapDataUrl) + '" alt="Property Map" class="pa-img-thumb" />' +
            '<div style="flex:1; min-width:0; font-size:11.5px;">' +
              '<div><strong>Contractor Property Map: ' + esc(paPmMeta.label || 'Loaded') + '</strong></div>' +
              '<div class="muted">Used by Gemini Auto-Draw to place exterior equipment units.</div>' +
            '</div>' +
            '<button type="button" class="btn btn-ghost btn-xs danger-text" data-action="ws-pa-propmap-clear">Clear</button>' +
          '</div>'
        : '';

      paFormHtml = '<form id="form-ws-pa" style="display:flex; flex-direction:column; gap:10px;">' +
        '<div class="fi-section-card" id="ws-pa-sec-siteplan">' +
          '<button type="button" class="fi-section-head' + (wsUi.paSectionSitePlanOpen === false ? ' is-collapsed' : '') + '" data-action="ws-pa-toggle-section" data-section="siteplan">' +
            '<span>📐 1. Digital Site Plan &amp; Google Earth Scanner</span>' +
            '<span>' + (wsUi.paSectionSitePlanOpen === false ? '▸' : '▾') + '</span>' +
          '</button>' +
          (wsUi.paSectionSitePlanOpen === false ? '' : '<div class="fi-section-body">' +
            '<div class="grid-2" style="gap:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-pa-homeowner">Homeowner Name (for Site Plan)</label><input id="ws-pa-homeowner" class="input" type="text" value="' + esc(wsUi.paDraftHomeowner || '') + '" placeholder="e.g., STEVEN CHEN" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-pa-job-type">Job Type (Scope Rule)</label>' +
                '<select id="ws-pa-job-type" class="select">' +
                  '<option value="changeout"' + (wsUi.paDraftJobType !== 'new' ? ' selected' : '') + '>Change-Out (auto "like for like")</option>' +
                  '<option value="new"' + (wsUi.paDraftJobType === 'new' ? ' selected' : '') + '>New Installation</option>' +
                '</select>' +
              '</div>' +
            '</div>' +
            '<div class="grid-2" style="gap:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-pa-scope">Scope of Work (prefixed "Scope:")</label><input id="ws-pa-scope" class="input" type="text" value="' + esc(wsUi.paDraftScope || '') + '" placeholder="e.g., Change out (2) heat pump package units on roof" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-pa-bldg-type">Building Type (Verify w/ Street View)</label>' +
                '<select id="ws-pa-bldg-type" class="select">' +
                  ['SFR', 'APARTMENT', 'DUPLEX', 'COMMERCIAL'].map(function (bt) {
                    return '<option value="' + bt + '"' + ((wsUi.paDraftBuildingType || 'SFR') === bt ? ' selected' : '') + '>' + bt + (bt === 'SFR' ? ' (Single Family Residence)' : '') + '</option>';
                  }).join('') +
                '</select>' +
              '</div>' +
            '</div>' +
            '<div class="pa-importer-zone">' +
              '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center; justify-content:space-between;">' +
                '<div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">' +
                  '<a href="' + esc(paGeHref) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs" data-action="ws-pa-open-gearth">🌍 Open Google Earth ↗</a>' +
                  '<button type="button" class="btn btn-xs ' + (wsUi.paMapViewMode !== 'street' ? 'btn-emerald' : 'btn-secondary') + '" data-action="ws-pa-mode-aerial">🛰️ Aerial</button>' +
                  '<button type="button" class="btn btn-xs ' + (wsUi.paMapViewMode === 'street' ? 'btn-emerald' : 'btn-secondary') + '" data-action="ws-pa-mode-street">🚗 Street View</button>' +
                '</div>' +
                '<a href="' + esc(paSvHref) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs" data-action="ws-pa-open-streetview">🚗 Street View ↗</a>' +
              '</div>' +
              '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' +
                '<label class="btn btn-secondary btn-xs" style="cursor:pointer;">📁 Aerial / Photo<input id="ws-pa-site-file" type="file" accept="image/*" style="display:none;" /></label>' +
                '<label class="btn btn-secondary btn-xs" style="cursor:pointer;">🗺️ Contractor Prop Map<input id="ws-pa-propmap-file" type="file" accept="image/*" style="display:none;" /></label>' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-pa-site-paste">📋 Paste</button>' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-pa-fetch-sat">🛰️ Auto-Fetch Aerial</button>' +
              '</div>' +
              '<div style="display:flex; gap:6px; align-items:center;">' +
                '<input id="ws-pa-site-url" class="input" type="url" style="flex:1; padding:5px 9px; font-size:12px;" value="' + esc(wsUi.paSiteImageUrl || '') + '" placeholder="Paste Google / aerial image URL (https://...)" />' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-pa-site-load-url">Load URL</button>' +
              '</div>' +
              paImgPreviewHtml +
              paPmPreviewHtml +
            '</div>' +
            '<div style="display:flex; gap:7px; flex-wrap:wrap; align-items:center;">' +
              '<button type="button" class="btn btn-primary btn-xs" data-action="ws-pa-gemini-draw">✨ Draw Site Plan with Gemini</button>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-pa-done-import">✓ Done Import — Open Editor</button>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-pa-open-blank-siteplan">📐 Blank Site Plan</button>' +
              (wsUi.paSitePlanReady
                ? '<button type="button" class="status-pill status-in" style="border:none; cursor:pointer; font-size:11px;" data-action="ws-pa-download-siteplan">✓ ' + esc(wsUi.paSitePlanFileName || 'Site Plan.pdf') + ' · Download</button>'
                : '') +
            '</div>' +
          '</div>') +
        '</div>' +
        '<div class="fi-section-card" id="ws-pa-sec-pdf">' +
          '<button type="button" class="fi-section-head' + (wsUi.paSectionPdfOpen === false ? ' is-collapsed' : '') + '" data-action="ws-pa-toggle-section" data-section="pdf">' +
            '<span>📄 2. Permit Policies · PDF Reader &amp; Editor</span>' +
            '<span>' + (wsUi.paSectionPdfOpen === false ? '▸' : '▾') + '</span>' +
          '</button>' +
          (wsUi.paSectionPdfOpen === false ? '' : '<div class="fi-section-body">' +
            '<div class="muted" style="font-size:11.5px;">Open municipal permit policy PDFs to read, annotate, highlight, whiteout, add text/checkmarks/dates, draw signatures, rotate pages, print, or save edited PDFs.</div>' +
            '<div style="display:flex; gap:7px; flex-wrap:wrap; align-items:center;">' +
              '<label class="btn btn-secondary btn-xs" style="cursor:pointer;">📂 Upload Policy PDF<input id="ws-pa-pdf-file" type="file" accept="application/pdf" style="display:none;" /></label>' +
              '<button type="button" class="btn btn-primary btn-xs" data-action="ws-pa-open-pdf-editor">📄 Open PDF Reader &amp; Editor</button>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-pa-open-sample-pdf">📋 Sample Policy PDF</button>' +
              (wsUi.paSitePlanReady ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-pa-edit-siteplan-pdf">📐 Edit Site Plan PDF</button>' : '') +
            '</div>' +
          '</div>') +
        '</div>' +
        '<div class="fi-section-card" id="ws-pa-sec-notes">' +
          '<button type="button" class="fi-section-head' + (wsUi.paSectionNotesOpen === false ? ' is-collapsed' : '') + '" data-action="ws-pa-toggle-section" data-section="notes">' +
            '<span>📋 3. Application Status &amp; Notes</span>' +
            '<span>' + (wsUi.paSectionNotesOpen === false ? '▸' : '▾') + '</span>' +
          '</button>' +
          (wsUi.paSectionNotesOpen === false ? '' : '<div class="fi-section-body">' +
            '<div class="grid-2" style="gap:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-pa-status">Application Status</label>' +
                '<select id="ws-pa-status" class="select">' +
                  ['Submitted', 'Site Plan Ready', 'In Progress', 'Corrections Needed', 'Approved / Issued', 'On Hold'].map(function (opt) {
                    return '<option value="' + esc(opt) + '"' + ((wsUi.paDraftStatus || 'Submitted') === opt ? ' selected' : '') + '>' + esc(opt) + '</option>';
                  }).join('') +
                '</select>' +
              '</div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ws-pa-notes">Notes / Portal Ref #</label><input id="ws-pa-notes" class="input" type="text" value="' + esc(wsUi.paDraftNotes || '') + '" placeholder="Confirmation #, municipal note, or hold reason..." /></div>' +
            '</div>' +
          '</div>') +
        '</div>' +
      '</form>';
    }

    var dispFooterHtml = isInv
      ? '<div class="mc-disp-grid mc-disp-grid-4">' +
          '<button type="button" class="mc-disp-btn mc-disp-green" data-action="ws-mc-submit-disp" data-disp="Invoiced">&#10003; Invoiced</button>' +
          '<button type="button" class="mc-disp-btn mc-disp-red" data-action="ws-mc-submit-disp" data-disp="On Hold">&#9208; On Hold</button>' +
          '<button type="button" class="mc-disp-btn mc-disp-amber" data-action="ws-mc-flag-review" title="Record & flag this important Job ID for review in Operations Hub and EOD email">&#128681; Flag for Review</button>' +
          '<button type="button" class="mc-disp-btn mc-disp-indigo" data-action="ws-mc-submit-disp" data-disp="Fees in Ext — Needs Review">&#9873; Fees in Ext</button>' +
        '</div>'
      : (isFiOutbound
          ? '<div class="mc-disp-grid-5" style="grid-template-columns:repeat(3,minmax(0,1fr));">' +
              '<button type="button" class="mc-disp-btn mc-disp-green" data-action="ws-fi-ob-disp" data-disp="Scheduled">&#10003; Scheduled</button>' +
              '<button type="button" class="mc-disp-btn mc-disp-indigo" data-action="ws-fi-ob-disp" data-disp="VM + Text Sent">📞 VM + Text</button>' +
              '<button type="button" class="mc-disp-btn mc-disp-amber-solid" data-action="ws-fi-ob-disp" data-disp="Callback / Follow-Up">🔁 Callback</button>' +
              '<button type="button" class="mc-disp-btn mc-disp-amber-solid" data-action="ws-fi-ob-disp" data-disp="Mail Certified Letter">&#9993; Mail Certified Letter</button>' +
              '<button type="button" class="mc-disp-btn mc-disp-red" data-action="ws-fi-ob-disp" data-disp="Hold / Not Ready">&#9888; Hold</button>' +
              '<button type="button" class="mc-disp-btn mc-disp-slate" data-action="ws-fi-ob-disp" data-disp="No Answer">&#10005; No Answer</button>' +
            '</div>'
          : (isFinalInsp
              ? '<div class="mc-disp-grid mc-disp-grid-4">' +
                  '<button type="button" class="mc-disp-btn mc-disp-indigo" data-action="ws-mc-submit-disp" data-disp="">&#10003; Save Selected Disp.</button>' +
                  '<button type="button" class="mc-disp-btn mc-disp-green" data-action="ws-mc-submit-disp" data-disp="Final Scheduled">&#10003; Final Scheduled</button>' +
                  '<button type="button" class="mc-disp-btn mc-disp-amber-solid" data-action="ws-mc-submit-disp" data-disp="Follow-Up Required">🔔 Follow-Up Req.</button>' +
                  '<button type="button" class="mc-disp-btn mc-disp-red" data-action="ws-mc-submit-disp" data-disp="OG / Permit Issue (Needs Attention)">&#9888; Hold / Attention</button>' +
                '</div>'
          : (isPermitApp
              ? '<div class="mc-disp-grid">' +
                  '<button type="button" class="mc-disp-btn mc-disp-green" data-action="ws-mc-submit-disp" data-disp="Submitted">&#10003; Submitted</button>' +
                  '<button type="button" class="mc-disp-btn mc-disp-indigo" data-action="ws-mc-submit-disp" data-disp="Site Plan Ready">📐 Site Plan Ready</button>' +
                  '<button type="button" class="mc-disp-btn mc-disp-amber-solid" data-action="ws-mc-submit-disp" data-disp="On Hold">&#9208; On Hold / Corrections</button>' +
                '</div>'
              : '<div class="mc-disp-grid">' +
                  '<button type="button" class="mc-disp-btn mc-disp-green" data-action="ws-mc-submit-disp" data-disp="Completed">&#10003; Completed</button>' +
                  '<button type="button" class="mc-disp-btn mc-disp-indigo" data-action="ws-mc-submit-disp" data-disp="Submitted">&#8635; Submitted</button>' +
                  '<button type="button" class="mc-disp-btn mc-disp-red" data-action="ws-mc-submit-disp" data-disp="Exception / Hold">&#8855; Exception / Hold</button>' +
                '</div>')));

    var totalLedgerCount = isInv
      ? (state.invoicingTracker || []).length
      : (isFiOutbound
          ? fiAllCaJobs.length
          : (state.workspaceLogs || []).filter(function (l) { return l && l.workflowId === currentProj.id; }).length);

    var rightPaneHtml = '';
    if (wsUi.widthMode !== 'full') {
      var activePortalObj = portals.find(function (p) { return p.url === wsUi.activePortalUrl; }) || portals[0] || {};
      var dockedBodyHtml = '';
      if (wsUi.rightMode === 'airtable') {
        dockedBodyHtml = renderFiAirtablePane(state, emp, portals);
      } else if (wsUi.rightMode === 'ledger') {
        dockedBodyHtml = isInv
          ? renderInvoicingLedger(state)
          : (isFiOutbound ? renderFiOutboundLedger(state, emp) : (isFinalInsp ? renderFinalInspectionLedger(state, emp) : renderStandardLedger(state, emp, currentProj)));
      } else if (wsUi.rightMode === 'embed') {
        dockedBodyHtml =
          '<div style="padding:7px 12px; background:#fffbeb; border-bottom:1px solid #fde68a; font-size:11.5px; color:#92400e; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; flex-shrink:0;">' +
            '<span>Showing <strong>' + esc(activePortalObj.shortLabel || activePortalObj.label || 'Client Portal') + '</strong> in-page. If blank due to Zoho/QBO <code>X-Frame-Options</code> SSO policy, snap it to the right half window:</span>' +
            '<button type="button" class="btn btn-primary btn-xs" data-action="ws-mc-launch-docked">&#8599; Snap to Right Half</button>' +
          '</div>' +
          '<iframe class="mc-portal-iframe" src="' + esc(wsUi.activePortalUrl) + '" referrerpolicy="no-referrer-when-downgrade" title="Client Portal"></iframe>';
      } else {
        dockedBodyHtml = '<div class="mc-docked-wrap">' +
          '<div class="mc-docked-center">' +
            '<div class="mc-docked-icon">↗</div>' +
            '<div style="font-size:17px; font-weight:800; color:var(--text);">Docked Side-by-Side Client Browser Active</div>' +
            '<div style="font-size:12.5px; color:var(--text-muted); max-width:440px;">Zoho CRM &amp; QuickBooks Online open snapped to the <strong>right half of your screen</strong> automatically when launched, keeping SSO logins intact.</div>' +
            '<div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:center;">' +
              '<button type="button" class="btn btn-primary btn-sm" data-action="ws-mc-launch-docked">↗ Snap / Focus Right-Half Window</button>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-view-embed">&#128421; Try Embedded Right Frame</button>' +
              (isInv ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-inv-open-all">🚀 Launch All 4 Zoho/QBO Tools</button>' : '') +
            '</div>' +
            '<div class="mc-portal-switcher">' +
              '<div style="font-size:10.5px; font-weight:800; letter-spacing:0.05em; color:var(--text-muted); margin-bottom:8px;">1-CLICK RIGHT-SIDE PORTAL SWITCHER</div>' +
              '<div style="display:flex; flex-wrap:wrap; gap:6px; justify-content:center;">' + rightPortalBtns + '</div>' +
            '</div>' +
          '</div>' +
          '<div style="background:var(--surface); border:1px solid var(--border); border-radius:10px; padding:10px 12px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">' +
            '<span style="font-size:12px;"><strong>' + totalLedgerCount + '</strong> records in ' + esc(currentProj.client + ' · ' + currentProj.name) + ' tracker (' + todayDone + ' today)</span>' +
            '<div style="display:flex; gap:6px;">' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-view-ledger">📋 View Tracker Ledger (' + totalLedgerCount + ')</button>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="client-reporting" data-report-wf-id="' + esc(currentProj.id) + '" data-report-client="' + esc(currentProj.client || 'iPermit') + '">📊 Client Reporting →</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      }

      rightPaneHtml = '<section class="mc-pane">' +
        '<div class="mc-browser-bar">' +
          '<div class="mc-url-box tabular" title="' + esc(wsUi.activePortalUrl || 'https://airtable.com/app2IR5bEsg3r9FHh') + '">' + esc(wsUi.rightMode === 'airtable' ? 'Airtable Codebook · Search & Portal Sidecar (Read-Only)' : (wsUi.activePortalUrl || 'https://ipermitpro.com')) + '</div>' +
          '<select id="ws-mc-right-mode" class="select" style="width:auto; padding:4px 8px; font-size:12px;">' +
            ((isFinalInsp || isPermitApp) ? '<option value="airtable"' + (wsUi.rightMode === 'airtable' ? ' selected' : '') + '>🔍 Airtable Codebook (Search &amp; Find)</option>' : '') +
            '<option value="docked"' + (wsUi.rightMode === 'docked' ? ' selected' : '') + '>Docked Right-Half Window</option>' +
            '<option value="embed"' + (wsUi.rightMode === 'embed' ? ' selected' : '') + '>Embedded Right Pane Frame</option>' +
            '<option value="ledger"' + (wsUi.rightMode === 'ledger' ? ' selected' : '') + '>Tracker Ledger (' + totalLedgerCount + ' Records)</option>' +
          '</select>' +
          '<button type="button" class="btn btn-primary btn-xs" data-action="ws-mc-launch-docked">↗ Snap Right Half</button>' +
        '</div>' +
        dockedBodyHtml +
      '</section>';
    }

    var splitCls = 'mc-split mc-w-' + wsUi.widthMode + ' mc-h-' + wsUi.heightMode;

    if (isFinalInsp && !isFiOutbound) {
      var fiFuTotalCount = fiUnresolvedFollowUps.length;
      var fiSelectedDispLabel = fiEditingLog ? (fiEditingLog.disposition || fiEditingLog.status || 'Final Scheduled') : (wsUi.fiDraftDisposition || 'Final Scheduled');
      var fiCurSec = wsUi.fiActiveSection || 'ho';
      var fiIsFocused = wsUi.fiViewMode !== 'all';
      var fiHoDoneInit = Boolean((fiEditingLog && fiEditingLog.homeownerName && fiEditingLog.address) || false);
      var fiDetDoneInit = Boolean(fiEditingLog && (fiEditingLog.preferredDate || fiEditingLog.permitNumber) && fiSelectedDispLabel);
      var fiSumDoneInit = Boolean(fiEditingLog && fiEditingLog.summaryNotes && countUnfilledFiPlaceholders(fiEditingLog.summaryNotes) === 0);

      var fiRightPaneStreamlined = '';
      if (wsUi.widthMode !== 'full') {
        var fiRightBarHtml = wsUi.rightMode === 'airtable'
          ? ''
          : '<div class="mc-browser-bar">' +
              '<div class="mc-url-box tabular" title="' + esc(wsUi.activePortalUrl || 'https://ipermitpro.com') + '">' + esc(wsUi.activePortalUrl || 'https://ipermitpro.com') + '</div>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-jump-followups">← Sidecar</button>' +
              '<button type="button" class="btn btn-primary btn-xs" data-action="ws-mc-launch-docked">↗ Snap Right Half</button>' +
            '</div>';
        fiRightPaneStreamlined = '<section class="mc-pane fi-right-pane">' +
          fiRightBarHtml +
          dockedBodyHtml +
        '</section>';
      }

      var fiTopPortalsHtml = (portals || []).map(function (p) {
        return '<a href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer" class="fi-top-portal-link" title="' + esc(p.note || p.label) + '">' + esc(p.shortLabel || p.label) + ' ↗</a>';
      }).join('');

      var fiGuidebookScan = getActiveFiGuidebookScan();
      var fiGuidebookBannerHtml = '';
      if (fiGuidebookScan && (fiGuidebookScan.alerts.length > 0 || fiGuidebookScan.aiLoading)) {
        var gbSevCls = fiGuidebookScan.acked
          ? 'is-acked'
          : (fiGuidebookScan.criticalCount > 0 ? 'is-critical' : (fiGuidebookScan.warnCount > 0 ? 'is-warn' : 'is-info'));
        var gbAiPill = fiGuidebookScan.aiLoading
          ? '<span class="fi-gb-ai-pill is-scanning">✨ AI scanning notes…</span>'
          : (fiGuidebookScan.aiVerified ? '<span class="fi-gb-ai-pill is-verified">✨ AI Smart-Read</span>' : '');
        var gbItemsHtml = fiGuidebookScan.alerts.map(function (al) {
          var qBtn = '';
          if (al.quickAction === 'apply-onsite') {
            qBtn = '<button type="button" class="btn btn-primary btn-xs fi-gb-quick-btn" data-action="ws-fi-gb-apply-onsite">⚡ Set Tech On-Site + Tag</button>';
          } else if (al.quickAction === 'apply-ladder') {
            qBtn = '<button type="button" class="btn btn-secondary btn-xs fi-gb-quick-btn" data-action="ws-fi-gb-apply-ladder" data-ladder-val="Contractor Ladder">⚡ Set Contractor Ladder</button>';
          } else if (al.quickAction === 'apply-ipermit-ladder') {
            qBtn = '<button type="button" class="btn btn-secondary btn-xs fi-gb-quick-btn" data-action="ws-fi-gb-apply-ladder" data-ladder-val="iPermit-Provided Ladder (Email Robert Magana)">⚡ Set iPermit Ladder</button>';
          }
          return '<div class="fi-gb-item is-' + esc(al.severity) + '">' +
            '<div class="fi-gb-item-main">' +
              '<div class="fi-gb-item-head">' +
                '<span class="fi-gb-sev-dot"></span>' +
                '<strong class="fi-gb-item-title">' + esc(al.title) + '</strong>' +
                '<span class="fi-gb-src-pill">' + esc(al.source) + '</span>' +
              '</div>' +
              '<div class="fi-gb-excerpt">' + highlightGuidebookProseHtml(al.excerpt) + '</div>' +
            '</div>' +
            (qBtn ? ('<div class="fi-gb-item-act">' + qBtn + '</div>') : '') +
          '</div>';
        }).join('');

        fiGuidebookBannerHtml = '<div id="ws-fi-guidebook-alerts" class="fi-gb-banner ' + gbSevCls + '">' +
          '<div class="fi-gb-banner-head">' +
            '<div class="fi-gb-banner-left">' +
              '<span class="fi-gb-banner-title">' +
                (fiGuidebookScan.acked
                  ? ('✓ Guidebook Rules Reviewed (' + fiGuidebookScan.alerts.length + ')')
                  : ((fiGuidebookScan.criticalCount > 0 ? '🚨 ' : '⚠ ') + 'Guidebook Action Required (' + fiGuidebookScan.alerts.length + ')')) +
              '</span>' +
              gbAiPill +
            '</div>' +
            '<div class="fi-gb-banner-actions">' +
              '<button type="button" class="btn btn-xs ' + (fiGuidebookScan.acked ? 'btn-secondary' : 'btn-emerald') + '" id="ws-fi-gb-ack-btn" data-action="ws-fi-gb-ack">' + (fiGuidebookScan.acked ? '✓ Reviewed' : '✓ Mark Reviewed / N/A') + '</button>' +
              '<button type="button" class="btn-ghost btn-xs" data-action="ws-fi-gb-toggle">' + (wsUi.fiGuidebookCollapsed ? 'Show ▾' : 'Hide ▴') + '</button>' +
            '</div>' +
          '</div>' +
          (wsUi.fiGuidebookCollapsed ? '' : ('<div class="fi-gb-list">' + (gbItemsHtml || '<div class="muted" style="font-size:11.5px;">Scanning Airtable guidebook notes with AI…</div>') + '</div>')) +
        '</div>';
      }

      return '<div class="fi-ws-shell" id="ws-fi-streamlined-root">' +
        '<header class="fi-top-bar">' +
          '<div class="fi-top-left">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-exit">&larr; Exit</button>' +
            '<div class="fi-top-brand">' +
              '<span class="fi-client-badge">' + esc(currentProj.client) + '</span>' +
              '<span class="fi-top-title">Final Inspection</span>' +
            '</div>' +
            '<select id="ws-fi-subworkflow" class="select fi-top-wf-sel" aria-label="Final Inspection Workflow">' +
              '<option value="standard" selected>Standard</option>' +
              '<option value="outbound">📞 ARS Outbound (' + fiObQueuedTotal + ')</option>' +
            '</select>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="client-reporting" data-report-wf-id="' + esc(currentProj.id) + '" data-report-client="' + esc(currentProj.client || 'iPermit') + '" title="Open Final Inspection Reporting">📊 Reporting</button>' +
          '</div>' +
          '<div class="fi-top-center">' +
            (isClockedHere
              ? '<span class="status-pill status-in fi-top-shift-pill"><span class="dot"></span>Clocked In</span>'
              : '<button type="button" class="btn btn-emerald btn-xs fi-top-clock-btn" data-action="ws-clock-switch" data-wf-id="' + esc(currentProj.id) + '">' + (openShift ? 'Switch Shift' : 'Clock In') + '</button>') +
            '<div class="mc-timer-pill fi-top-timer">' +
              '<span class="mc-timer-dot"></span>' +
              '<span id="ws-aht-clock" class="tabular">' + formatMmSs(elapsedSec) + '</span>' +
              '<button type="button" class="btn-ghost btn-xs" style="padding:0 3px;" data-action="ws-aht-reset" title="Reset item timer">&#8635;</button>' +
            '</div>' +
            '<span id="ws-sla-live-text" class="' + getFiTopSlaClass(elapsedSec, wsUi.ahtRunning) + '">' + esc(formatFiTopSlaText(elapsedSec, wsUi.ahtRunning)) + '</span>' +
            '<span class="fi-target-pill tabular" id="ws-fi-target-pill">Target: ' + batchCount + ' / ' + wsUi.dailyTarget + '</span>' +
            '<div class="fi-top-portals" id="ws-fi-portal-tools" aria-label="Client Portals">' +
              '<span class="fi-top-portals-lbl">Portals:</span>' +
              fiTopPortalsHtml +
            '</div>' +
          '</div>' +
          '<div class="fi-top-right">' +
            (Solari.RingCentral && Solari.RingCentral.renderTopPill ? Solari.RingCentral.renderTopPill() : '') +
            '<button type="button" id="ws-fi-top-fu-pill" class="fi-fu-pill ' + (fiFuTotalCount > 0 ? 'is-due' : 'is-clear') + '" data-action="ws-fi-jump-followups" title="Open Follow-Ups tab in right sidecar">' +
              '<span class="fi-fu-dot' + (fiFuTotalCount > 0 ? ' fi-fu-dot-pulse' : '') + '"></span>' +
              '<span class="tabular">' + (fiFuTotalCount > 0 ? ('Follow-Ups: ' + fiFuTotalCount + ' Due') : 'Follow-Ups (0)') + '</span>' +
            '</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-jump-sop" title="Open Script & SOP in right sidecar">📖 SOP</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-open-followup-modal" title="Open Final Inspection Tracking Ledger">📋 Ledger</button>' +
            '<div class="fi-layout-wrap">' +
              '<button type="button" id="ws-fi-layout-btn" class="btn btn-secondary btn-xs fi-gear-btn" data-action="ws-fi-layout-toggle" aria-expanded="false" aria-controls="ws-fi-layout-popover" title="Pane layout &amp; sidecar settings">⚙</button>' +
              '<div id="ws-fi-layout-popover" class="fi-layout-popover" hidden>' +
                '<div class="fi-pop-section">' +
                  '<div class="fi-pop-label">Tracker Width</div>' +
                  '<div class="fi-pop-seg">' +
                    ['compact:40/60', '5050:50/50', 'wide:60/40', 'full:Full'].map(function (item) {
                      var pts = item.split(':');
                      return '<button type="button" class="mc-seg-btn' + (wsUi.widthMode === pts[0] ? ' active' : '') + '" data-action="ws-mc-width" data-val="' + pts[0] + '">' + pts[1] + '</button>';
                    }).join('') +
                  '</div>' +
                '</div>' +
                '<div class="fi-pop-section">' +
                  '<div class="fi-pop-label">Pane Height</div>' +
                  '<div class="fi-pop-seg">' +
                    ['fit:Fit', 'tall:Tall', 'auto:Auto'].map(function (item) {
                      var pts = item.split(':');
                      return '<button type="button" class="mc-seg-btn' + (wsUi.heightMode === pts[0] ? ' active' : '') + '" data-action="ws-mc-height" data-val="' + pts[0] + '">' + pts[1] + '</button>';
                    }).join('') +
                  '</div>' +
                '</div>' +
                '<div class="fi-pop-section">' +
                  '<label class="fi-pop-label" for="ws-mc-right-mode">Right Sidecar Mode</label>' +
                  '<select id="ws-mc-right-mode" class="select" style="width:100%; padding:4px 8px; font-size:12px;">' +
                    '<option value="airtable"' + (wsUi.rightMode === 'airtable' ? ' selected' : '') + '>Follow-Ups &amp; Codebook Sidecar</option>' +
                    '<option value="ledger"' + (wsUi.rightMode === 'ledger' ? ' selected' : '') + '>Full Tracker Ledger (' + totalLedgerCount + ')</option>' +
                    '<option value="docked"' + (wsUi.rightMode === 'docked' ? ' selected' : '') + '>Docked Portal Window</option>' +
                    '<option value="embed"' + (wsUi.rightMode === 'embed' ? ' selected' : '') + '>Embedded Portal Frame</option>' +
                  '</select>' +
                '</div>' +
                '<div class="fi-pop-footer">' +
                  '<button type="button" class="btn btn-secondary btn-xs" style="width:100%;" data-action="ws-mc-new">+ Reset / New Item</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</header>' +

        '<div class="' + splitCls + ' fi-ws-split">' +
          '<section class="mc-pane fi-left-pane">' +
            '<div class="fi-intake-strip" id="ws-fi-intake-strip">' +
              '<div class="fi-intake-grid">' +
                '<div class="form-group" style="margin:0;">' +
                  '<label class="form-label" for="ws-fi-job">Job# *</label>' +
                  '<input id="ws-fi-job" class="input tabular" type="text" value="' + esc(fiEditingLog ? (fiEditingLog.jobNumber || fiEditingLog.caseNumber || '') : '') + '" placeholder="e.g., 2409112 (or NA)" />' +
                '</div>' +
                '<div class="form-group" style="margin:0;">' +
                  '<label class="form-label" for="ws-fi-phone">Phone # * <span class="fi-label-hint">(Starts SLA)</span></label>' +
                  '<div style="display:flex; gap:4px; align-items:center;"><input id="ws-fi-phone" class="input tabular" type="text" inputmode="tel" style="flex:1;" value="' + esc(fiEditingLog ? (fiEditingLog.phoneNumber || '') : '') + '" placeholder="(XXX) XXX-XXXX (or NA)" /><button type="button" class="btn btn-secondary btn-xs" data-action="rc-dial-input" data-target-id="ws-fi-phone" title="Dial via RingCentral">📞</button></div>' +
                '</div>' +
                '<div class="form-group" style="margin:0;">' +
                  '<label class="form-label" for="ws-fi-contractor-code">Contractor Code <span class="fi-label-hint">(Auto-notes)</span></label>' +
                  '<input id="ws-fi-contractor-code" class="input tabular" type="text" value="' + esc(fiEditingLog ? (fiEditingLog.contractorCode || '') : (wsUi.fiDraftContractorCode || '')) + '" placeholder="e.g., CS-103140" />' +
                '</div>' +
                '<div class="fi-locked-date-wrap" title="Date is locked to real-time Pacific date (read-only)">' +
                  '<span class="fi-locked-date-ico">🔒</span>' +
                  '<input id="ws-fi-date" class="fi-locked-date-input tabular" type="text" value="' + esc(fiLockedDisplayDate) + '" readonly aria-readonly="true" aria-label="Locked Pacific Date" />' +
                '</div>' +
              '</div>' +
              (wsUi.fiLastSavedBanner
                ? '<div class="fi-saved-toast-inline">' +
                    '<span>&#10003; Saved <strong>Job #' + esc(wsUi.fiLastSavedBanner.jobNumber) + '</strong> &middot; ' + esc(wsUi.fiLastSavedBanner.disposition) + (wsUi.fiLastSavedBanner.needsFollowUp ? (' &middot; 🔔 Follow-Up ' + esc(wsUi.fiLastSavedBanner.followUpDueDate || 'Flagged')) : '') + '</span>' +
                    '<button type="button" class="btn-ghost btn-xs" data-action="ws-fi-jump-followups">View in Follow-Ups →</button>' +
                  '</div>'
                : '') +
            '</div>' +
            fiGuidebookBannerHtml +

            '<div class="fi-section-tabs" id="ws-fi-section-tabs" role="tablist">' +
              '<div class="fi-section-tabs-left">' +
                '<button type="button" role="tab" aria-selected="' + (fiCurSec === 'ho' ? 'true' : 'false') + '" class="fi-sec-tab' + (fiCurSec === 'ho' ? ' active' : '') + '" data-action="ws-fi-section-tab" data-section="ho">' +
                  '<span>1. H/O Info</span>' +
                  '<span id="ws-fi-tab-ho-chk" class="fi-tab-chk' + (fiHoDoneInit ? ' is-done' : '') + '">✓</span>' +
                '</button>' +
                '<button type="button" role="tab" aria-selected="' + (fiCurSec === 'details' ? 'true' : 'false') + '" class="fi-sec-tab' + (fiCurSec === 'details' ? ' active' : '') + '" data-action="ws-fi-section-tab" data-section="details">' +
                  '<span>2. Inspection &amp; Tags</span>' +
                  '<span id="ws-fi-tab-details-chk" class="fi-tab-chk' + (fiDetDoneInit ? ' is-done' : '') + '">✓</span>' +
                '</button>' +
                '<button type="button" role="tab" aria-selected="' + (fiCurSec === 'summary' ? 'true' : 'false') + '" class="fi-sec-tab' + (fiCurSec === 'summary' ? ' active' : '') + '" data-action="ws-fi-section-tab" data-section="summary">' +
                  '<span>3. Summary &amp; Copy</span>' +
                  '<span id="ws-fi-tab-summary-chk" class="fi-tab-chk' + (fiSumDoneInit ? ' is-done' : '') + '">✓</span>' +
                '</button>' +
              '</div>' +
              '<button type="button" id="ws-fi-view-mode-btn" class="fi-view-mode-btn" data-action="ws-fi-toggle-view-mode" title="Switch between single focused section and continuous all-sections view">' +
                (fiIsFocused ? 'View: Focused Step' : 'View: All Sections') +
              '</button>' +
            '</div>' +

            '<div class="mc-pane-body fi-form-body">' +
              fiFormHtml +
            '</div>' +

            '<div class="mc-disp-footer fi-footer-3btn">' +
              '<div class="mc-disp-meta">' +
                '<label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer;"><input id="ws-mc-exit-after" type="checkbox" /><span>Go on Break after completing this item</span></label>' +
                '<button type="button" class="fi-instance-copy-btn tabular" data-action="ws-mc-copy-instance" title="Click to copy instance ID">ID: ' + esc(shortInst) + ' ⧉</button>' +
              '</div>' +
              '<div class="fi-disp-row-5">' +
                '<button type="button" class="fi-footer-btn fi-btn-hold" data-action="ws-mc-submit-disp" data-disp="OG / Permit Issue (Needs Attention)">⚠ Hold</button>' +
                '<button type="button" class="fi-footer-btn fi-btn-followup" data-action="ws-mc-submit-disp" data-disp="Follow-Up Required">🔔 Follow-Up</button>' +
                '<button type="button" class="fi-footer-btn fi-btn-inquiry" data-action="ws-mc-submit-disp" data-disp="General Inquiry">💬 General Inquiry</button>' +
                '<button type="button" class="fi-footer-btn fi-btn-nodetails" data-action="ws-mc-submit-disp" data-disp="No Details Provided">⊘ No Details Provided</button>' +
                '<button type="button" id="ws-fi-save-primary-btn" class="fi-footer-btn fi-btn-primary-save" data-action="ws-mc-submit-disp" data-disp="">✓ Save: ' + esc(fiSelectedDispLabel) + ' &amp; Next</button>' +
              '</div>' +
            '</div>' +
          '</section>' +
          fiRightPaneStreamlined +
        '</div>' +
      '</div>';
    }

    return '<div class="' + splitCls + '">' +
      '<section class="mc-pane">' +
        '<div class="mc-pane-head">' +
          '<div style="display:flex; align-items:center; gap:10px; min-width:0;">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-exit">&larr; Exit</button>' +
            '<div style="min-width:0;">' +
              '<div style="font-size:10.5px; font-weight:700; letter-spacing:0.04em; color:var(--text-muted); text-transform:uppercase;">' + esc(currentProj.client) + ' &bull; ' + (isInv ? 'INVOICED' : 'COMPLETED') + ' TODAY: ' + todayDone + '</div>' +
              '<div style="font-size:15px; font-weight:800; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + esc(currentProj.client + ' - ' + currentProj.name) + '</div>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
            '<div class="mc-timer-pill">' +
              '<span class="mc-timer-dot"></span>' +
              '<span id="ws-aht-clock" class="tabular">' + formatMmSs(elapsedSec) + '</span>' +
              '<button type="button" class="btn-ghost btn-xs" style="padding:0 3px;" data-action="ws-aht-reset" title="Reset item timer">&#8635;</button>' +
            '</div>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-new">+ New</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-view-ledger" title="Open Tracker Ledger">📋 Ledger</button>' +
          '</div>' +
        '</div>' +

        '<div class="mc-toolbar-strip">' +
          '<div class="mc-seg-group">' +
            (isFinalInsp
              ? '<label for="ws-fi-subworkflow" style="color:var(--text-muted); font-weight:700;">Workflow:</label>' +
                '<select id="ws-fi-subworkflow" class="select" style="width:auto; padding:3px 8px; font-size:11.5px; font-weight:600;">' +
                  '<option value="standard"' + (wsUi.fiSubWorkflow !== 'outbound' ? ' selected' : '') + '>Standard Final Inspection</option>' +
                  '<option value="outbound"' + (wsUi.fiSubWorkflow === 'outbound' ? ' selected' : '') + '>📞 ARS Outbound (' + fiObQueuedTotal + ' left)</option>' +
                '</select>'
              : '<span style="font-size:11.5px; font-weight:700; color:var(--text-muted);">Workflow: <strong style="color:var(--text);">' + esc(currentProj.name) + '</strong></span>') +
            '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="client-reporting" data-report-wf-id="' + esc(currentProj.id) + '" data-report-client="' + esc(currentProj.client || 'iPermit') + '" title="Open ' + esc(currentProj.name) + ' Reporting">📊 Reporting</button>' +
            '<button type="button" id="ws-mc-sop-top-btn" class="btn btn-secondary btn-xs" data-action="ws-mc-toggle-sop" title="Auto-detected SOP Cheat Sheet for ' + esc(sopInfo.label) + '">📋 SOP Cheat Sheet (' + (wsUi.sopVisible ? 'Hide ▾' : 'Show ▸') + ')</button>' +
          '</div>' +
          '<div class="mc-seg-group">' +
            '<span style="color:var(--text-muted); font-weight:600;">Tracker Width:</span>' +
            ['compact:Compact', '5050:50/50', 'wide:Wide', 'full:Full Width'].map(function (item) {
              var pts = item.split(':');
              return '<button type="button" class="mc-seg-btn' + (wsUi.widthMode === pts[0] ? ' active' : '') + '" data-action="ws-mc-width" data-val="' + pts[0] + '">' + pts[1] + '</button>';
            }).join('') +
          '</div>' +
          '<div class="mc-seg-group">' +
            '<span style="color:var(--text-muted); font-weight:600;">Height:</span>' +
            ['fit:Fit Screen', 'tall:Tall', 'auto:Auto-Expand'].map(function (item) {
              var pts = item.split(':');
              return '<button type="button" class="mc-seg-btn' + (wsUi.heightMode === pts[0] ? ' active' : '') + '" data-action="ws-mc-height" data-val="' + pts[0] + '">' + pts[1] + '</button>';
            }).join('') +
          '</div>' +
        '</div>' +

        '<div class="mc-pane-body">' +
          (wsUi.sopVisible
            ? '<div class="mc-sop-card" id="ws-mc-sop-drawer">' +
                '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:5px;">' +
                  '<span style="font-weight:800; font-size:11px; text-transform:uppercase; letter-spacing:0.04em;">SOP CHEAT-SHEET · ' + esc(sopInfo.label.toUpperCase()) + '</span>' +
                  '<button type="button" class="btn-ghost btn-xs" data-action="ws-mc-toggle-sop">Hide ▴</button>' +
                '</div>' +
                sopQuickHtml +
              '</div>'
            : '') +
          fiAlertsHtml +
          (isFiOutbound
            ? fiOutboundFormHtml
            : ('<div class="mc-ref-box">' +
            '<label class="form-label" for="' + (isInv ? 'ws-inv-job' : (isFinalInsp ? 'ws-fi-job' : (isPermitApp ? 'ws-pa-job' : 'ws-case-num'))) + '" style="margin:0;">' + (isInv ? 'Zoho Job ID * &amp; Invoice # (Recorded to Client Reporting)' : (isFinalInsp ? 'Job# * &amp; Locked Date (Pacific Real-Time — Read-Only)' : (isPermitApp ? 'Job ID * &amp; Locked Date (Pacific Real-Time — Read-Only)' : 'Case / Permit / Reference # *'))) + '</label>' +
            '<div class="mc-ref-row">' +
              (isInv
                ? '<input id="ws-inv-job" class="input tabular" type="text" placeholder="Zoho Job ID (e.g., 2278550)..." required />' +
                  '<input id="ws-inv-qb" class="input tabular" type="text" style="max-width:190px;" placeholder="Invoice # (e.g., 734810)" aria-label="Invoice Number" />'
                : (isFinalInsp
                    ? '<input id="ws-fi-job" class="input tabular" type="text" value="' + esc(fiEditingLog ? (fiEditingLog.jobNumber || fiEditingLog.caseNumber || '') : '') + '" placeholder="Copy Job# (e.g., 2409112)..." required />' +
                      '<input id="ws-fi-date" class="input tabular" type="text" style="max-width:140px; background:var(--surface-subtle); cursor:not-allowed; color:var(--text-secondary);" value="' + esc(fiLockedDisplayDate) + '" readonly aria-readonly="true" title="Date is locked to real-time Pacific date and cannot be modified" />'
                    : (isPermitApp
                        ? '<input id="ws-pa-job" class="input tabular" type="text" value="' + esc(wsUi.paDraftJobId || '') + '" placeholder="Job ID (e.g., 2280961)..." required />' +
                          '<input id="ws-pa-date" class="input tabular" type="text" style="max-width:140px; background:var(--surface-subtle); cursor:not-allowed; color:var(--text-secondary);" value="' + esc(paLockedDate) + '" readonly aria-readonly="true" />'
                        : '<input id="ws-case-num" class="input tabular" type="text" placeholder="Paste Case / Permit # (e.g., PERM-2026-4418)..." required />'))) +
              '<button type="button" class="btn btn-secondary btn-xs" style="white-space:nowrap;" data-action="ws-mc-complete-next">' + (isInv ? 'Invoiced &amp; Next' : (isPermitApp ? 'Submit &amp; Next' : 'Complete &amp; Next')) + '</button>' +
            '</div>' +
            (isFinalInsp
              ? '<div class="grid-2" style="gap:8px; margin-top:2px;">' +
                  '<div class="form-group" style="margin:0;">' +
                    '<label class="form-label" for="ws-fi-phone">Phone number * (Starts SLA Timer)</label>' +
                    '<div style="display:flex; gap:4px; align-items:center;"><input id="ws-fi-phone" class="input tabular" type="tel" style="flex:1;" value="' + esc(fiEditingLog ? (fiEditingLog.phoneNumber || '') : '') + '" placeholder="(XXX) XXX-XXXX" /><button type="button" class="btn btn-secondary btn-xs" data-action="rc-dial-input" data-target-id="ws-fi-phone" title="Dial via RingCentral">📞</button></div>' +
                  '</div>' +
                  '<div class="form-group" style="margin:0;">' +
                    '<label class="form-label" for="ws-fi-contractor-code">Contractor Code (Auto-Searches Notes)</label>' +
                    '<input id="ws-fi-contractor-code" class="input tabular" type="text" value="' + esc(fiEditingLog ? (fiEditingLog.contractorCode || '') : (wsUi.fiDraftContractorCode || '')) + '" placeholder="e.g., CS-103140, 1041772, 1039820..." />' +
                  '</div>' +
                '</div>'
              : (isPermitApp
                  ? '<div class="grid-2" style="gap:8px; margin-top:2px;">' +
                      '<div class="form-group" style="margin:0;">' +
                        '<label class="form-label" for="ws-pa-contractor-code">Contractor ID (Auto-Searches Airtable)</label>' +
                        '<input id="ws-pa-contractor-code" class="input tabular" type="text" value="' + esc(wsUi.fiDraftContractorCode || '') + '" placeholder="e.g., CS-103140, 1041772..." />' +
                      '</div>' +
                      '<div class="form-group" style="margin:0;">' +
                        '<label class="form-label" for="ws-pa-address">Address * (Auto-Matches City Guide)</label>' +
                        '<input id="ws-pa-address" class="input" type="text" value="' + esc(wsUi.fiDraftAddress || '') + '" placeholder="e.g., 1045 23rd Street, Santa Monica, CA, 90403" />' +
                      '</div>' +
                    '</div>'
                  : '')) +
            '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; font-size:11.5px;">' +
              '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
                '<button type="button" class="btn-ghost btn-xs" data-action="ws-mc-copy-instance">Quick Copy: <code class="tabular">instanceId: ' + esc(wsUi.instanceId) + '</code></button>' +
                '<span class="status-pill status-billable tabular" style="font-size:10px;">Target: ' + batchCount + ' / ' + wsUi.dailyTarget + '</span>' +
              '</div>' +
              (isClockedHere
                ? '<span class="status-pill status-in" style="font-size:10.5px;"><span class="dot"></span>Shift Segment Active</span>'
                : '<button type="button" class="btn btn-emerald btn-xs" data-action="ws-clock-switch" data-wf-id="' + esc(currentProj.id) + '">' + (openShift ? 'Switch Segment Here' : 'Clock In Here') + '</button>') +
            '</div>' +
            ((isInv && wsUi.lastRecordedBanner)
              ? '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:6px 9px; border-radius:7px; background:#ecfdf5; border:1px solid #a7f3d0; font-size:11.5px; color:#065f46;">' +
                  '<span>&#10003; Recorded <strong>Job #' + esc(wsUi.lastRecordedBanner.jobId) + '</strong> (' + esc(wsUi.lastRecordedBanner.status) + (wsUi.lastRecordedBanner.needsReview ? ' · &#128681; Flagged Review' : '') + ')</span>' +
                  '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="client-reporting" data-report-wf-id="' + esc(currentProj.id) + '" data-report-client="' + esc(currentProj.client || 'iPermit') + '">&#128202; View in Reporting &rarr;</button>' +
                '</div>'
              : '') +
            ((isFinalInsp && !isFiOutbound && wsUi.fiLastSavedBanner)
              ? '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:6px 9px; border-radius:7px; background:#ecfdf5; border:1px solid #a7f3d0; font-size:11.5px; color:#065f46;">' +
                  '<span>&#10003; Saved <strong>Job #' + esc(wsUi.fiLastSavedBanner.jobNumber) + '</strong> &middot; ' + esc(wsUi.fiLastSavedBanner.disposition) + (wsUi.fiLastSavedBanner.needsFollowUp ? (' &middot; 🔔 Follow-Up ' + esc(wsUi.fiLastSavedBanner.followUpDueDate || 'Flagged')) : '') + '</span>' +
                  '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-view-ledger">View Ledger &rarr;</button>' +
                '</div>'
              : '') +
            ((isPermitApp && wsUi.paLastSavedBanner)
              ? '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:6px 9px; border-radius:7px; background:#ecfdf5; border:1px solid #a7f3d0; font-size:11.5px; color:#065f46;">' +
                  '<span>&#10003; Logged Permit App <strong>Job #' + esc(wsUi.paLastSavedBanner.jobNumber) + '</strong> &middot; ' + esc(wsUi.paLastSavedBanner.status) + (wsUi.paLastSavedBanner.sitePlanGenerated ? ' &middot; 📐 Site Plan PDF' : '') + '</span>' +
                  '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-view-ledger">View Ledger &rarr;</button>' +
                '</div>'
              : '') +
          '</div>')) +

          (isFiOutbound ? '' : ((isFinalInsp ? fiFormHtml : (isPermitApp ? paFormHtml : ('<div style="border:1px solid var(--border); border-radius:10px; overflow:hidden;">' +
            '<button type="button" data-action="ws-mc-toggle-capture" style="width:100%; display:flex; justify-content:space-between; align-items:center; padding:9px 12px; background:var(--surface-subtle); border:none; font-weight:700; font-size:12.5px; color:var(--text); cursor:pointer;">' +
              '<span>&#9881; 1. Workflow Data Capture (' + (isInv ? '7 Fields + QA Checks' : 'Production Fields') + ')</span>' +
              '<span>' + (wsUi.captureOpen ? '▾' : '▸') + '</span>' +
            '</button>' +
            (wsUi.captureOpen ? '<div style="padding:10px 12px;">' + formHtml + '</div>' : '') +
          '</div>'))) +

          ((isFinalInsp || isPermitApp) ? '' : '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
            '<span style="font-size:11.5px; color:var(--text-muted); font-weight:600;">Portals &amp; Tools:</span>' +
            portalLinksHtml +
          '</div>') +

          '<div class="mc-sla-monitor">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">' +
              '<strong style="font-size:12px; color:#9a3412;">&#9201; ' + esc(currentProj.client) + ' Live SLA Monitor:</strong>' +
              '<span id="ws-sla-live-text" class="status-pill ' + (wsUi.ahtRunning ? 'status-in' : 'status-out') + ' tabular" style="font-size:11px;">' + esc(wsUi.ahtRunning ? formatSlaStatus(elapsedSec) : (isFinalInsp ? 'Waiting for Phone Number...' : formatSlaStatus(elapsedSec))) + '</span>' +
            '</div>' +
            (isInv
              ? '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
                  '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-preset" data-preset="std-invoice">Standard Invoice Preset</button>' +
                  '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-preset" data-preset="fees-ext">⚠️ Fees in Ext Preset (Jen Review)</button>' +
                '</div>'
              : '') +
          '</div>')) +
        '</div>' +

        '<div class="mc-disp-footer">' +
          '<div class="mc-disp-meta">' +
            '<label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer;"><input id="ws-mc-exit-after" type="checkbox" /><span>Exit queue / Go on Break after completing this item</span></label>' +
            '<span class="tabular">Instance: ' + esc(shortInst) + '</span>' +
          '</div>' +
          dispFooterHtml +
        '</div>' +
      '</section>' +
      rightPaneHtml +
    '</div>';
  }

  function renderAgentWorkspace(state) {
    var emp = Solari.Store.getActiveEmployee();
    if (wsUi.mode === 'active') {
      return renderActiveMission(state, emp);
    }
    return renderQueueSelector(state, emp);
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.Workspace = {
    render: renderAgentWorkspace,
    getMode: function () { return wsUi.mode || 'queue'; },
    setOpsSearch: function (v) { wsUi.opsSearch = String(v || ''); },
    setOpsFilter: function (v) { wsUi.opsFilter = v || 'all'; },
    setOpsLayout: function (v) { wsUi.opsLayout = v === 'grid' ? 'grid' : 'list'; },
    resetOpsFilters: function () { wsUi.opsSearch = ''; wsUi.opsFilter = 'all'; },
    isFiStandardActive: isFiStandardActive,
    isFiFullBleedActive: isFiFullBleedActive,
    getFiAirtableSyncMeta: getFiAirtableSyncMeta,
    setFiActiveSection: function (sec) {
      if (sec === 'ho' || sec === 'details' || sec === 'summary') wsUi.fiActiveSection = sec;
      return wsUi.fiActiveSection;
    },
    getFiActiveSection: function () { return wsUi.fiActiveSection || 'ho'; },
    toggleFiViewMode: function () {
      wsUi.fiViewMode = wsUi.fiViewMode === 'all' ? 'focused' : 'all';
      return wsUi.fiViewMode;
    },
    getFiViewMode: function () { return wsUi.fiViewMode || 'focused'; },
    toggleFiShowAllTags: function () {
      wsUi.fiShowAllTags = !wsUi.fiShowAllTags;
      return wsUi.fiShowAllTags;
    },
    getFiShowAllTags: function () { return Boolean(wsUi.fiShowAllTags); },
    countUnfilledFiPlaceholders: countUnfilledFiPlaceholders,
    formatFiTopSlaText: formatFiTopSlaText,
    getFiTopSlaClass: getFiTopSlaClass,
    FI_QUICK_TAGS: FI_QUICK_TAGS,
    scanFiGuidebookAlerts: scanFiGuidebookAlerts,
    getActiveFiGuidebookScan: getActiveFiGuidebookScan,
    ackFiGuidebookAlerts: function (acked) {
      var sc = getActiveFiGuidebookScan();
      wsUi.fiGuidebookAckKey = acked && sc && sc.matchKey ? sc.matchKey : '';
      return Boolean(wsUi.fiGuidebookAckKey);
    },
    toggleFiGuidebookCollapse: function () {
      wsUi.fiGuidebookCollapsed = !wsUi.fiGuidebookCollapsed;
      return wsUi.fiGuidebookCollapsed;
    },
    setFiGuidebookAiLoading: function (key) {
      wsUi.fiGuidebookAiLoadingKey = String(key || '');
    },
    setFiGuidebookAiResult: function (key, result) {
      if (!key) return;
      wsUi.fiGuidebookAiCache = wsUi.fiGuidebookAiCache || {};
      wsUi.fiGuidebookAiCache[key] = result || { usedGemini: false, alerts: [] };
      if (wsUi.fiGuidebookAiLoadingKey === key) wsUi.fiGuidebookAiLoadingKey = '';
    },
    startMission: startMission,
    exitMission: exitMission,
    selectWorkflow: function (wfId) { return startMission(wfId); },
    getSelectedWorkflowId: function () { return wsUi.selectedWfId; },
    setFiSubWorkflow: function (mode) {
      wsUi.fiSubWorkflow = mode === 'outbound' ? 'outbound' : 'standard';
      wsUi.sopVisible = false;
    },
    getFiSubWorkflow: function () { return wsUi.fiSubWorkflow || 'standard'; },
    setFiObCity: function (c) { wsUi.fiObCity = c || 'All'; },
    getFiObCity: function () { return wsUi.fiObCity || 'All'; },
    setFiObStatus: function (st) { wsUi.fiObStatus = st || 'Queued'; },
    getFiObStatus: function () { return wsUi.fiObStatus || 'Queued'; },
    setFiObSearch: function (q) { wsUi.fiObSearch = q || ''; },
    getFiObSearch: function () { return wsUi.fiObSearch || ''; },
    setFiObActiveJobId: function (id) { wsUi.fiObActiveJobId = id || ''; },
    getFiObActiveJobId: function () { return wsUi.fiObActiveJobId || ''; },
    toggleFiObNote: function () { wsUi.fiObNoteExpanded = !wsUi.fiObNoteExpanded; },
    toggleFiObShowAll: function () { wsUi.fiObShowAll = !wsUi.fiObShowAll; },
    getFilteredFiOutboundQueue: getFilteredFiOutboundQueue,
    parseArsCsvText: parseArsCsvText,
    getCombinedFiCodebook: getCombinedFiCodebook,
    setFiGeminiState: function (key, opts) {
      var k = String(key || '').trim().toLowerCase();
      if (!k) return;
      var o = opts || {};
      if (o.loading === true) {
        wsUi.fiGeminiLoadingKey = k;
        wsUi.fiGeminiOpenKeys = wsUi.fiGeminiOpenKeys || {};
        wsUi.fiGeminiOpenKeys[k] = true;
      } else if (o.loading === false && wsUi.fiGeminiLoadingKey === k) {
        wsUi.fiGeminiLoadingKey = '';
      }
      if (o.guide) {
        wsUi.fiGeminiTransientGuides = wsUi.fiGeminiTransientGuides || {};
        wsUi.fiGeminiTransientGuides[k] = o.guide;
        wsUi.fiGeminiOpenKeys = wsUi.fiGeminiOpenKeys || {};
        wsUi.fiGeminiOpenKeys[k] = true;
      }
      if (o.open === false && wsUi.fiGeminiOpenKeys) {
        delete wsUi.fiGeminiOpenKeys[k];
      } else if (o.open === true) {
        wsUi.fiGeminiOpenKeys = wsUi.fiGeminiOpenKeys || {};
        wsUi.fiGeminiOpenKeys[k] = true;
      }
    },
    getFiGeminiTransientGuide: function (key) {
      var k = String(key || '').trim().toLowerCase();
      if (!k) return null;
      return (wsUi.fiGeminiTransientGuides && wsUi.fiGeminiTransientGuides[k]) || null;
    },
    getFiCityGuideContext: function (cityName) {
      var cbAll = getCombinedFiCodebook();
      var target = String(cityName || '').trim().toLowerCase();
      var baseTgt = target.split(',')[0].replace(/\(.*?\)/g, '').trim();
      var cityObj = (cbAll.cities || []).find(function (cc) {
        return cc && String(cc.city || '').trim().toLowerCase() === target;
      }) || (cbAll.cities || []).find(function (cc) {
        return cc && baseTgt && String(cc.city || '').split(',')[0].replace(/\(.*?\)/g, '').trim().toLowerCase() === baseTgt;
      }) || null;
      var contractorCode = String(wsUi.fiDraftContractorCode || '').trim();
      var matchedCts = (Array.isArray(wsUi.fiContractorMatches) && wsUi.fiContractorMatches.length)
        ? wsUi.fiContractorMatches
        : ((cbAll.contractors || []).filter(function (ct) {
            return contractorCode && ct && String(ct.contractorCode || '').trim().toLowerCase() === contractorCode.toLowerCase();
          }));
      var ctTop = matchedCts[0] || null;
      var ctNotes = ctTop
        ? [ctTop.hotTip, ctTop.rule, ctTop.notes, ctTop.onsiteAvailability ? ('Onsite: ' + ctTop.onsiteAvailability) : '', ctTop.provideLadder ? ('Ladder: ' + ctTop.provideLadder) : ''].filter(Boolean).join(' | ')
        : '';
      var cityNotes = cityObj
        ? [cityObj.notes, cityObj.cutoff ? ('Cutoff: ' + cityObj.cutoff) : '', cityObj.hours ? ('Hours: ' + cityObj.hours) : '', cityObj.ogRequired ? ('OG: ' + cityObj.ogRequired) : '', cityObj.requiredDocs ? ('Docs: ' + cityObj.requiredDocs) : ''].filter(Boolean).join(' | ')
        : '';
      return {
        city: (cityObj && cityObj.city) || cityName || '',
        county: (cityObj && cityObj.county) || '',
        state: (cityObj && cityObj.state) || '',
        finalSchedulingPortalUrl: (cityObj && cityObj.portalUrl) || '',
        permitType: wsUi.fiDraftInspectionType || 'Final Inspection',
        contractorId: (ctTop && (ctTop.contractorCode || ctTop.contractor)) || contractorCode || '',
        mustDo: (cityObj && cityObj.mustDo) || '',
        cityStep: (cityObj && cityObj.cityStep) || '',
        contractorStep: (cityObj && cityObj.contractorStep) || '',
        howToSchedule: (cityObj && cityObj.howToSchedule) || '',
        schedulingMethod: (cityObj && (cityObj.scheduleBy || cityObj.channel)) || '',
        blueBookNotes: cityNotes,
        contractorNotes: ctNotes
      };
    },
    findMatchedCityFromAddress: findMatchedCityFromAddress,
    buildFiComplianceSignals: buildFiComplianceSignals,
    fetchLiveFiAirtable: fetchLiveFiAirtable,
    setLiveAirtableData: function (data) {
      wsUi.fiAtLiveData = data || null;
      wsUi.fiAtLiveLoaded = Boolean(data);
      wsUi.fiAtLiveSyncedAt = (data && data.syncedAt) || (data ? Date.now() : 0);
      wsUi.fiAtLiveError = '';
    },
    setFiAtStateFilter: function (st) { wsUi.fiAtStateFilter = st || 'all'; },
    setFiAtExplorerState: function (patch) {
      if (!patch || typeof patch !== 'object') return;
      ['fiAtExplorerBases', 'fiAtExplorerBaseId', 'fiAtExplorerTables', 'fiAtExplorerTableId', 'fiAtExplorerRecords', 'fiAtExplorerSearch', 'fiAtExplorerLoading', 'fiAtExplorerError'].forEach(function (k) {
        if (patch[k] !== undefined) wsUi[k] = patch[k];
      });
    },
    getFiAtExplorerState: function () {
      return {
        bases: wsUi.fiAtExplorerBases,
        baseId: wsUi.fiAtExplorerBaseId,
        tables: wsUi.fiAtExplorerTables,
        tableId: wsUi.fiAtExplorerTableId,
        records: wsUi.fiAtExplorerRecords,
        search: wsUi.fiAtExplorerSearch,
        loading: wsUi.fiAtExplorerLoading,
        error: wsUi.fiAtExplorerError
      };
    },
    setFiEditingLogId: function (id) { wsUi.fiEditingLogId = id || ''; },
    getFiEditingLogId: function () { return wsUi.fiEditingLogId || ''; },
    setFiSelectedTags: function (tags) { wsUi.fiSelectedTags = Array.isArray(tags) ? tags.slice() : []; },
    getFiSelectedTags: function () { return (wsUi.fiSelectedTags || []).slice(); },
    toggleFiTag: function (tag) {
      var list = wsUi.fiSelectedTags || [];
      var idx = list.indexOf(tag);
      if (idx === -1) list.push(tag);
      else list.splice(idx, 1);
      wsUi.fiSelectedTags = list;
      return list.slice();
    },
    setFiCodebookTab: function (tab) { wsUi.fiCodebookTab = tab || 'search'; },
    getFiCodebookTab: function () { return wsUi.fiCodebookTab || 'search'; },
    setFiCodebookFilter: function (flt) { wsUi.fiCodebookFilter = flt || 'all'; },
    setFiCodebookSearch: function (q) { wsUi.fiCodebookSearch = q || ''; },
    setFiLedgerFilter: function (flt) { wsUi.fiLedgerFilter = flt || 'all'; },
    setFiLedgerSearch: function (q) { wsUi.fiLedgerSearch = q || ''; },
    toggleFiLedgerDetail: function (logId) {
      if (!logId) return false;
      wsUi.fiLedgerExpandedIds = wsUi.fiLedgerExpandedIds || {};
      wsUi.fiLedgerExpandedIds[logId] = !wsUi.fiLedgerExpandedIds[logId];
      return wsUi.fiLedgerExpandedIds[logId];
    },
    toggleFiLedgerMineOnly: function () {
      wsUi.fiLedgerMineOnly = !wsUi.fiLedgerMineOnly;
      return wsUi.fiLedgerMineOnly;
    },
    renderFinalInspectionLedgerModal: function (state) {
      return renderFinalInspectionLedger(state || (Solari.Store && Solari.Store.getState ? Solari.Store.getState() : {}), Solari.Store.getActiveEmployee(), { isModal: true });
    },
    setOpsHubTab: function (t) { wsUi.opsHubTab = t === 'corrections' ? 'corrections' : 'workflows'; },
    setOpsCorrFilter: function (f) { wsUi.opsCorrFilter = f || 'all'; },
    renderFiOutboundLedgerModal: function (state) {
      return renderFiOutboundLedger(state || (Solari.Store && Solari.Store.getState ? Solari.Store.getState() : {}), Solari.Store.getActiveEmployee());
    },
    toggleFiFollowUps: function () { wsUi.fiFollowUpExpanded = !wsUi.fiFollowUpExpanded; },
    findMatchedContractorsByCode: findMatchedContractorsByCode,
    setFiContractorMatchState: function (patch) {
      if (!patch || typeof patch !== 'object') return;
      if (patch.matches !== undefined) wsUi.fiContractorMatches = Array.isArray(patch.matches) ? patch.matches : [];
      if (patch.loading !== undefined) wsUi.fiContractorSearchLoading = Boolean(patch.loading);
      if (patch.error !== undefined) wsUi.fiContractorSearchError = String(patch.error || '');
      if (patch.syncedAt !== undefined) wsUi.fiContractorSearchSyncedAt = Number(patch.syncedAt) || 0;
    },
    setFiInspectorSynced: function (ts) { wsUi.fiLastInspectorSyncAt = Number(ts) || Date.now(); },
    getActiveSopInfo: function (state) {
      var wfs = getOperationalWorkflows();
      var proj = wfs.find(function (w) { return w.id === wsUi.selectedWfId; }) || wfs[0] || { id: wsUi.selectedWfId, name: wsUi.selectedWfId };
      return resolveActiveSopCheatSheet(state || (Solari.Store && Solari.Store.getState ? Solari.Store.getState() : {}), proj);
    },
    setFiDraftState: function (patch) {
      if (!patch || typeof patch !== 'object') return;
      if (patch.address !== undefined) wsUi.fiDraftAddress = String(patch.address || '');
      if (patch.contractorCode !== undefined) wsUi.fiDraftContractorCode = String(patch.contractorCode || '');
      if (patch.prefDate !== undefined) wsUi.fiDraftPrefDate = String(patch.prefDate || '');
      if (patch.backupDate !== undefined) wsUi.fiDraftBackupDate = String(patch.backupDate || '');
      if (patch.followUpDueDate !== undefined) wsUi.fiDraftFollowUpDate = String(patch.followUpDueDate || '');
      if (patch.confirmationMethod !== undefined) wsUi.fiDraftConfirmation = String(patch.confirmationMethod || 'TEXT CONF - PHONE NUMBER');
      if (patch.tagSearch !== undefined) wsUi.fiTagSearch = String(patch.tagSearch || '');
      if (patch.ladder !== undefined) wsUi.fiDraftLadder = String(patch.ladder || 'No Ladder Needed');
      if (patch.permitStatus !== undefined) wsUi.fiDraftPermitStatus = String(patch.permitStatus || 'On Hand (Ready)');
      if (patch.disposition !== undefined) wsUi.fiDraftDisposition = String(patch.disposition || 'Final Scheduled');
      if (patch.jobSource !== undefined) wsUi.fiDraftJobSource = String(patch.jobSource || 'Phone Call');
      if (patch.inspectionType !== undefined) wsUi.fiDraftInspectionType = String(patch.inspectionType || 'Electrical');
      if (patch.schedulingChannel !== undefined) wsUi.fiDraftSchedulingChannel = String(patch.schedulingChannel || 'Portal Scheduling');
      if (patch.summaryTemplate !== undefined) wsUi.fiDraftTemplateKey = String(patch.summaryTemplate || 'phone-call');
      if (patch.summaryNotes !== undefined) wsUi.fiDraftSummaryNotes = String(patch.summaryNotes || '');
      if (patch.summaryNotesEdited !== undefined) wsUi.fiSummaryNotesEdited = Boolean(patch.summaryNotesEdited);
    },
    isFiSummaryNotesEdited: function () { return Boolean(wsUi.fiSummaryNotesEdited); },
    getFiTemplateKey: function () { return wsUi.fiDraftTemplateKey || 'phone-call'; },
    toggleFiSection: function (sec) {
      if (sec === 'ho') wsUi.fiSectionHoOpen = wsUi.fiSectionHoOpen === false ? true : false;
      else if (sec === 'details') wsUi.fiSectionDetailsOpen = wsUi.fiSectionDetailsOpen === false ? true : false;
      else if (sec === 'summary') wsUi.fiSectionSummaryOpen = wsUi.fiSectionSummaryOpen === false ? true : false;
    },
    buildFiTemplateNotes: buildFiTemplateNotes,
    buildFiInspectionSummaryText: buildFiInspectionSummaryText,
    setFiLastSavedBanner: function (rec) {
      wsUi.fiLastSavedBanner = rec ? {
        jobNumber: rec.jobNumber || rec.caseNumber || '',
        disposition: rec.disposition || rec.status || 'Completed',
        needsFollowUp: Boolean(rec.needsFollowUp),
        followUpDueDate: rec.followUpDueDate || ''
      } : null;
    },
    resetFiDrafts: resetFiDrafts,
    resetPaDrafts: resetPaDrafts,
    usesAirtableCodebook: usesAirtableCodebook,
    setPaDraftState: function (patch) {
      if (!patch || typeof patch !== 'object') return;
      if (patch.jobId !== undefined) wsUi.paDraftJobId = String(patch.jobId || '');
      if (patch.homeowner !== undefined) wsUi.paDraftHomeowner = String(patch.homeowner || '');
      if (patch.scope !== undefined) wsUi.paDraftScope = String(patch.scope || '');
      if (patch.status !== undefined) wsUi.paDraftStatus = String(patch.status || 'Submitted');
      if (patch.notes !== undefined) wsUi.paDraftNotes = String(patch.notes || '');
      if (patch.siteImageUrl !== undefined) wsUi.paSiteImageUrl = String(patch.siteImageUrl || '');
      if (patch.siteImageDataUrl !== undefined) wsUi.paSiteImageDataUrl = String(patch.siteImageDataUrl || '');
      if (patch.siteImageMeta !== undefined) wsUi.paSiteImageMeta = patch.siteImageMeta || null;
      if (patch.sitePlanReady !== undefined) wsUi.paSitePlanReady = Boolean(patch.sitePlanReady);
      if (patch.sitePlanFileName !== undefined) wsUi.paSitePlanFileName = String(patch.sitePlanFileName || '');
      if (patch.jobType !== undefined) wsUi.paDraftJobType = String(patch.jobType || 'changeout');
      if (patch.buildingType !== undefined) wsUi.paDraftBuildingType = String(patch.buildingType || 'SFR');
      if (patch.propertyMapDataUrl !== undefined) wsUi.paPropertyMapDataUrl = String(patch.propertyMapDataUrl || '');
      if (patch.propertyMapMeta !== undefined) wsUi.paPropertyMapMeta = patch.propertyMapMeta || null;
      if (patch.mapViewMode !== undefined) wsUi.paMapViewMode = String(patch.mapViewMode || 'aerial');
      if (patch.coords !== undefined) wsUi.paSiteCoords = patch.coords || null;
      if (patch.ftPerPx !== undefined) wsUi.paSiteFtPerPx = Number(patch.ftPerPx) || 0.35;
    },
    getPaDraftState: function () {
      return {
        jobId: wsUi.paDraftJobId,
        contractorCode: wsUi.fiDraftContractorCode,
        address: wsUi.fiDraftAddress,
        homeowner: wsUi.paDraftHomeowner,
        scope: wsUi.paDraftScope,
        status: wsUi.paDraftStatus,
        notes: wsUi.paDraftNotes,
        jobType: wsUi.paDraftJobType,
        buildingType: wsUi.paDraftBuildingType,
        propertyMapDataUrl: wsUi.paPropertyMapDataUrl,
        propertyMapMeta: wsUi.paPropertyMapMeta,
        mapViewMode: wsUi.paMapViewMode,
        coords: wsUi.paSiteCoords,
        ftPerPx: wsUi.paSiteFtPerPx,
        siteImageUrl: wsUi.paSiteImageUrl,
        siteImageDataUrl: wsUi.paSiteImageDataUrl,
        siteImageMeta: wsUi.paSiteImageMeta,
        sitePlanReady: wsUi.paSitePlanReady,
        sitePlanFileName: wsUi.paSitePlanFileName
      };
    },
    setPaLastSavedBanner: function (rec) {
      wsUi.paLastSavedBanner = rec ? {
        jobNumber: rec.jobNumber || rec.caseNumber || '',
        status: rec.status || rec.disposition || 'Submitted',
        sitePlanGenerated: Boolean(rec.sitePlanGenerated)
      } : null;
    },
    togglePaSection: function (sec) {
      if (sec === 'siteplan') wsUi.paSectionSitePlanOpen = wsUi.paSectionSitePlanOpen === false ? true : false;
      else if (sec === 'pdf') wsUi.paSectionPdfOpen = wsUi.paSectionPdfOpen === false ? true : false;
      else if (sec === 'notes') wsUi.paSectionNotesOpen = wsUi.paSectionNotesOpen === false ? true : false;
    },
    getMode: function () { return wsUi.mode; },
    getInstanceId: function () { return wsUi.instanceId; },
    setWidthMode: function (m) { wsUi.widthMode = m || '5050'; },
    setHeightMode: function (m) { wsUi.heightMode = m || 'fit'; },
    setRightMode: function (m) { wsUi.rightMode = m || 'docked'; },
    getRightMode: function () { return wsUi.rightMode; },
    setActivePortalUrl: function (url) { wsUi.activePortalUrl = url || ''; },
    getActivePortalUrl: function () { return wsUi.activePortalUrl; },
    toggleSop: function () { wsUi.sopVisible = !wsUi.sopVisible; },
    toggleCapture: function () { wsUi.captureOpen = !wsUi.captureOpen; },
    resetBatch: function (state) {
      var emp = Solari.Store.getActiveEmployee();
      var tz = (emp && emp.timezone) || state.selectedTimezone || 'America/Los_Angeles';
      wsUi.batchBaseline = getTodayCompletedCount(state, emp, wsUi.selectedWfId, tz);
    },
    setInvSearch: function (q) { wsUi.invSearch = q || ''; },
    setInvStatus: function (st) { wsUi.invStatus = st || 'All'; },
    setInvDate: function (d) { wsUi.invDate = d || ''; },
    setInvFeesOnly: function (flag) { wsUi.invFeesOnly = Boolean(flag); },
    setInvReviewOnly: function (flag) { wsUi.invReviewOnly = Boolean(flag); },
    setBizSearch: function (q) { wsUi.bizSearch = q || ''; },
    toggleBizShowAll: function () { wsUi.bizShowAll = !wsUi.bizShowAll; },
    toggleBizCollapsed: function () { wsUi.bizCollapsed = !wsUi.bizCollapsed; },
    buildLedgerBusinessSummary: buildLedgerBusinessSummary,
    setLastRecorded: function (rec) {
      wsUi.lastRecordedBanner = rec ? {
        jobId: rec.jobId || '',
        status: rec.status || 'Invoiced',
        needsReview: Boolean(rec.needsReview)
      } : null;
    },
    toggleInvShowAll: function () { wsUi.invShowAll = !wsUi.invShowAll; },
    setLockCompany: function (locked, name) {
      wsUi.lockCompany = Boolean(locked);
      if (name !== undefined) wsUi.lockedCompanyName = String(name || '');
    },
    setLockMuni: function (locked, name) {
      wsUi.lockMuni = Boolean(locked);
      if (name !== undefined) wsUi.lockedMuniName = String(name || '');
    },
    startAht: startAht,
    pauseAht: pauseAht,
    resetAht: resetAht,
    isAhtRunning: function () { return wsUi.ahtRunning; },
    getAhtElapsedSec: getAhtElapsedSec,
    getAhtStartedAtMs: function () { return wsUi.ahtStartedAtMs || (Date.now() - getAhtElapsedMs()); },
    formatMmSs: formatMmSs,
    formatSlaStatus: formatSlaStatus,
    getFilteredInvoicingRecords: getFilteredInvoicingRecords
  };
})(window);
