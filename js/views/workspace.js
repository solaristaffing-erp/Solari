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
    sopVisible: true,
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
    geoStatus: {
      loading: false,
      checked: false,
      country: '',
      region: '',
      city: '',
      colo: '',
      isUs: false,
      error: ''
    }
  };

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
          shortLabel: 'iPermit Pro Portal',
          label: 'iPermit Pro Portal (Scheduling)',
          url: 'https://pro.ipermitusa.com',
          note: 'Primary permit management, status boxes & scheduling'
        },
        {
          id: 'tool-fi-airtable',
          shortLabel: 'Airtable Codebook',
          label: 'Airtable Codebook (City / Contractor)',
          url: 'https://airtable.com',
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
          shortLabel: 'RingCentral / Textline',
          label: 'RingCentral & Textline',
          url: 'https://app.ringcentral.com',
          note: '855-742-8171 calls, voicemails & homeowner SMS confirmations'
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
    var portals = getPortalsForWorkflow(wsUi.selectedWfId);
    wsUi.activePortalUrl = (portals[0] && portals[0].url) || '';
    var isUsBrowserWf = wsUi.selectedWfId === 'ipermit-final-inspection' || wsUi.selectedWfId === 'ipermit-permit-application';
    if (isUsBrowserWf) {
      if (Solari.Store && Solari.Store.isUsPortalBrowserActive && Solari.Store.isUsPortalBrowserActive()) {
        wsUi.rightMode = 'us-browser';
      }
      if (!wsUi.geoStatus.checked && !wsUi.geoStatus.loading) {
        fetchGeoStatus(false);
      }
    } else if (wsUi.rightMode === 'us-browser') {
      wsUi.rightMode = 'docked';
    }
    resetAht(true);
    return wsUi.selectedWfId;
  }

  function fetchGeoStatus(force) {
    if (wsUi.geoStatus.loading && !force) return Promise.resolve(wsUi.geoStatus);
    if (typeof global.fetch !== 'function') return Promise.resolve(wsUi.geoStatus);
    var baseUrl = String(global.SOLARI_API_BASE_URL || '').replace(/\/+$/, '');
    wsUi.geoStatus = Object.assign({}, wsUi.geoStatus, { loading: true, error: '' });
    return global.fetch(baseUrl + '/api/network/geo', { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        wsUi.geoStatus = {
          loading: false,
          checked: true,
          country: String((data && data.country) || '').toUpperCase(),
          region: String((data && data.region) || ''),
          city: String((data && data.city) || ''),
          colo: String((data && data.colo) || ''),
          isUs: Boolean(data && data.isUs),
          error: ''
        };
        if (Solari.UI && typeof Solari.UI.getView === 'function' && Solari.UI.getView() === 'agent-workspace') {
          Solari.UI.renderAll();
        }
        return wsUi.geoStatus;
      })
      .catch(function (err) {
        wsUi.geoStatus = {
          loading: false,
          checked: true,
          country: 'LOCAL',
          region: '',
          city: '',
          colo: '',
          isUs: false,
          error: String((err && err.message) || 'Offline')
        };
        if (Solari.UI && typeof Solari.UI.getView === 'function' && Solari.UI.getView() === 'agent-workspace') {
          Solari.UI.renderAll();
        }
        return wsUi.geoStatus;
      });
  }

  function renderGeoBadgeHtml() {
    var g = wsUi.geoStatus || {};
    var badgeHtml = '';
    if (g.loading && !g.checked) {
      badgeHtml = '<span class="status-pill status-out" style="font-size:10.5px;">🌐 Checking IP...</span>';
    } else if (g.checked && g.isUs) {
      var loc = [g.region || g.city, 'US'].filter(Boolean).join(', ');
      badgeHtml = '<span class="status-pill status-in" style="font-size:10.5px;" title="Your browser is currently exiting from a US IP address">🟢 US IP Active · ' + esc(loc) + '</span>';
    } else if (g.checked) {
      badgeHtml = '<span class="status-pill status-break" style="font-size:10.5px;" title="Local connection is outside Mainland US — use the Embedded US Browser tab for US portals">🟠 Non-US IP (' + esc(g.country || 'Unknown') + ') · Use US Browser</span>';
    } else {
      badgeHtml = '<span class="status-pill status-out" style="font-size:10.5px;">🌐 IP Unchecked</span>';
    }
    return '<span style="display:inline-flex; align-items:center; gap:4px;">' +
      badgeHtml +
      '<button type="button" class="btn-ghost btn-xs" style="padding:1px 5px;" data-action="ws-geo-refresh" title="Refresh detected IP country &amp; region">&#8635;</button>' +
    '</span>';
  }

  function renderUsBrowserConfigModalHtml() {
    var cfg = (Solari.Store && Solari.Store.getUsPortalBrowserConfig)
      ? Solari.Store.getUsPortalBrowserConfig()
      : { enabled: false, browserUrl: '', regionLabel: 'US-West (California)', provider: 'Kasm Workspaces Free (US Chrome)' };
    return '<form id="form-us-browser-config" class="form-stack">' +
      '<label class="checkbox-pill" style="justify-content:flex-start;">' +
        '<input id="us-browser-enabled" type="checkbox"' + (cfg.enabled ? ' checked' : '') + ' />' +
        '<span>Enable Embedded US Remote Browser inside Final Inspection Workspace</span>' +
      '</label>' +
      '<div class="form-group">' +
        '<label class="form-label" for="us-browser-url">Kasm / US Remote Browser URL (HTTPS)</label>' +
        '<input id="us-browser-url" class="input" type="url" placeholder="https://browser.solaristaffing.net" value="' + esc(cfg.browserUrl) + '" />' +
        '<div style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">Point to your free Mainland US Kasm Workspaces Chrome URL (exposed via Cloudflare Tunnel with zero open ports).</div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="form-group">' +
          '<label class="form-label" for="us-browser-region">Mainland US Region Label</label>' +
          '<input id="us-browser-region" class="input" type="text" placeholder="US-West · San Jose, CA" value="' + esc(cfg.regionLabel) + '" />' +
        '</div>' +
        '<div class="form-group">' +
          '<label class="form-label" for="us-browser-provider">Browser / Exit Provider</label>' +
          '<input id="us-browser-provider" class="input" type="text" placeholder="Kasm Workspaces Free (US Chrome)" value="' + esc(cfg.provider) + '" />' +
        '</div>' +
      '</div>' +
      '<div style="padding:10px 12px; border:1px solid var(--border); border-radius:8px; background:var(--surface-subtle); font-size:12px;">' +
        '<div style="font-weight:700; margin-bottom:5px;">Free Mainland US Setup Checklist (No Paid VPN Needed)</div>' +
        '<ol style="margin:0; padding-left:18px; line-height:1.5;">' +
          '<li>Launch an <strong>Oracle Cloud Always Free</strong> Ubuntu VM in <strong>US-West (San Jose/Phoenix)</strong> or <strong>US-East (Ashburn)</strong>.</li>' +
          '<li>Install <strong>Kasm Workspaces Community Edition</strong> (free up to 5 concurrent US Chrome sessions).</li>' +
          '<li>Expose Kasm over HTTPS via <strong>Cloudflare Tunnel</strong> (e.g., <code>https://browser.solaristaffing.net</code>) with <code>frame-ancestors https://erp.solaristaffing.net</code>.</li>' +
          '<li>Save the URL here — Final Inspection agents get instant in-workspace US Chrome access with zero laptop VPN install!</li>' +
        '</ol>' +
      '</div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-secondary" data-action="ws-us-browser-config-cancel">Cancel</button>' +
        '<button type="submit" class="btn btn-primary">Save &amp; Sync US Browser</button>' +
      '</div>' +
    '</form>';
  }

  function exitMission() {
    pauseAht();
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

  function renderQueueSelector(state, emp) {
    var workflows = getOperationalWorkflows();
    var tz = (emp && emp.timezone) || state.selectedTimezone || 'America/Los_Angeles';
    var fiObQueuedCount = (state.fiOutboundQueue || []).filter(function (j) {
      return j && Number(j.numberOfCalls || 0) === 0 && (String(j.queueStatus || 'Queued') === 'Queued' || j.queueStatus === 'In Progress');
    }).length;
    var rowsHtml = workflows.map(function (wf) {
      var count = wf.id === 'ipermit-invoice'
        ? (state.invoicingTracker || []).length
        : (state.workspaceLogs || []).filter(function (l) {
            return l && l.workflowId === wf.id && (Solari.Store.isSupervisorOrUp() || l.employeeId === emp.id);
          }).length;
      var todayDone = getTodayCompletedCount(state, emp, wf.id, tz);
      return '<div class="mc-queue-item">' +
        '<div>' +
          '<div class="mc-queue-item-title">' + esc(wf.client + ' - ' + wf.name) + '</div>' +
          '<div class="mc-queue-item-sub">' + esc(wf.client) + ' &bull; 100% Allocated &bull; Side-by-Side Browser Recorder &bull; ' + count + ' logged (' + todayDone + ' today)' +
            (wf.id === 'ipermit-final-inspection' ? (' &bull; <strong>' + fiObQueuedCount + ' CA Outbound (0 Calls)</strong>') : '') +
          '</div>' +
        '</div>' +
        '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' +
          (wf.id === 'ipermit-final-inspection'
            ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-start-outbound">📞 Outbound CA (' + fiObQueuedCount + ')</button>'
            : '') +
          '<button type="button" class="mc-start-btn" data-action="ws-mc-start" data-wf-id="' + esc(wf.id) + '">Start Recording &rarr;</button>' +
        '</div>' +
      '</div>';
    }).join('');

    return '<div class="mc-queue-shell">' +
      '<div class="mc-queue-card">' +
        '<div class="mc-queue-top">' +
          '<div>' +
            '<h1 class="mc-queue-title">Operations Hub</h1>' +
            '<p class="mc-queue-sub">Select an active campaign or client HITL workflow queue to begin working.</p>' +
          '</div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="client-reporting">📊 Client Reporting &rarr;</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="fi-simulator">🎓 FI02 Sim</button>' +
          '</div>' +
        '</div>' +
        '<div class="mc-queue-meta-bar">' +
          '<span>ALLOCATED CLIENT WORKFLOWS (FLIGHT PATH + 3RD-PARTY BROWSER)</span>' +
          '<span>' + workflows.length + ' ALLOCATED</span>' +
        '</div>' +
        '<div class="mc-queue-list">' + rowsHtml + '</div>' +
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
    var limit = wsUi.invShowAll ? filtered.length : 50;
    var visibleRows = filtered.slice(0, limit);

    var tableRowsHtml = visibleRows.map(function (r) {
      var st = (!r.status || r.status === 'Completed') ? 'Invoiced' : r.status;
      var stCls = st === 'Invoiced' ? 'status-in' : (st.indexOf('Fees') !== -1 || st === 'On Hold' ? 'status-late' : 'status-break');
      var isRev = Boolean(r.needsReview || r.heldForJenReview);
      var flagsHtml = [];
      if (isRev) flagsHtml.push('<span class="status-pill status-late" style="font-size:10px; background:#fef3c7; color:#92400e; border-color:#f59e0b;">&#128681; Review</span>');
      if (r.feesInExt) flagsHtml.push('<span class="status-pill status-late" style="font-size:10px;">fees in ext</span>');
      if (r.heldForJenReview && !r.needsReview) flagsHtml.push('<span class="status-pill status-pto" style="font-size:10px;">Jen Review</span>');
      if (r.zohoPriceVerified) flagsHtml.push('<span class="status-pill status-in" style="font-size:10px;">Price ✓</span>');
      if (r.qboEmailsChecked) flagsHtml.push('<span class="status-pill status-billable" style="font-size:10px;">Email ✓</span>');
      return '<tr' + (isRev ? ' style="background:rgba(245, 158, 11, 0.06);"' : '') + '>' +
        '<td class="tabular"><strong>' + esc(r.jobId || '—') + '</strong></td>' +
        '<td class="tabular">' + esc(r.date || '—') + '</td>' +
        '<td style="max-width:190px;"><button type="button" class="btn-ghost" data-action="open-business-summary" data-business="' + esc(r.company || 'Unspecified') + '" data-scope="ledger" style="padding:0; text-align:left; font-weight:700; color:var(--primary, #2563eb); text-decoration:underline; white-space:normal;" title="Click to summarize invoices filed for ' + esc(r.company || 'Unspecified') + '">' + esc(r.company || '—') + '</button><div style="font-size:10.5px; color:var(--text-muted);">' + esc(r.agentName || 'Jeneza Gallego') + '</div></td>' +
        '<td class="tabular">' + (r.qbInvoiceNumber ? '<strong>' + esc(r.qbInvoiceNumber) + '</strong>' : '<span style="color:var(--text-muted);">Pending</span>') + '</td>' +
        '<td>' +
          '<select class="select ws-inv-row-status" data-inv-id="' + esc(r.id) + '" style="padding:3px 6px; font-size:11.5px; min-width:126px;">' +
            '<option value="Invoiced"' + (st === 'Invoiced' ? ' selected' : '') + '>Invoiced</option>' +
            '<option value="On Hold"' + (st === 'On Hold' ? ' selected' : '') + '>On Hold</option>' +
            '<option value="Fees in Ext — Needs Review"' + (st === 'Fees in Ext — Needs Review' ? ' selected' : '') + '>Fees in Ext — Needs Review</option>' +
            '<option value="Pending"' + (st === 'Pending' ? ' selected' : '') + '>Pending</option>' +
          '</select>' +
          '<div style="margin-top:2px;"><span class="status-pill ' + stCls + '" style="font-size:10px;">' + esc(st) + '</span></div>' +
        '</td>' +
        '<td><div style="display:flex; flex-wrap:wrap; gap:3px;">' + (flagsHtml.join('') || 'Standard') + '</div>' + (r.reviewNote ? '<div style="font-size:10.5px; color:#92400e; margin-top:2px;">Note: ' + esc(r.reviewNote) + '</div>' : '') + '</td>' +
        '<td class="tabular">' + (Number(r.handlingSec) > 0 ? formatMmSs(r.handlingSec) : '—') + '</td>' +
        '<td style="max-width:160px; font-size:11.5px;">' + esc(r.notes || '—') + '</td>' +
        '<td><div style="display:flex; flex-direction:column; gap:4px; align-items:flex-end;">' +
          '<button type="button" class="btn ' + (isRev ? 'btn-primary' : 'btn-secondary') + ' btn-xs" data-action="ws-inv-toggle-review" data-inv-id="' + esc(r.id) + '" title="Flag important Job ID for review in Operations Hub & EOD report">' + (isRev ? '&#128681; Flagged' : '&#128681; Review') + '</button>' +
          '<button type="button" class="btn-ghost btn-xs danger-text" data-action="ws-inv-delete" data-inv-id="' + esc(r.id) + '">Remove</button>' +
        '</div></td>' +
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
      return j && (!Solari.Store.isCaliforniaAssignedCityRow || Solari.Store.isCaliforniaAssignedCityRow(j.streetAddress, j.assignedCity));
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
      var actBtn = st === 'In Progress'
        ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ob-claim" data-job-id="' + esc(j.id) + '">Open</button>'
        : (calls === 0 && st === 'Queued'
            ? '<button type="button" class="btn btn-primary btn-xs" data-action="ws-fi-ob-claim" data-job-id="' + esc(j.id) + '">Claim</button>'
            : '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-fi-ob-requeue" data-job-id="' + esc(j.id) + '">Requeue</button>');
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(j.jobNumber) + '</strong>' + (j.cityType ? '<div class="muted" style="font-size:10.5px;">' + esc(j.cityType) + '</div>' : '') + '</td>' +
        '<td><strong>' + esc(j.assignedCity) + '</strong><div class="muted" style="font-size:10.5px; max-width:170px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">' + esc(j.streetAddress) + '</div></td>' +
        '<td>' + esc(j.homeowner || '—') + '<div class="muted" style="font-size:10.5px;">' + esc(j.company || '') + '</div></td>' +
        '<td>' + esc(j.jobType || '—') + '<div class="muted" style="font-size:10.5px;">Permit: ' + esc(j.permitStatus || '—') + (j.hersStatus ? (' · HERS: ' + esc(j.hersStatus)) : '') + '</div></td>' +
        '<td><span class="status-pill ' + cls + '" style="font-size:10.5px;">' + esc(st) + '</span><div class="muted tabular" style="font-size:10.5px;">Calls: ' + calls + (j.claimedByName ? (' · ' + esc(j.claimedByName)) : '') + '</div></td>' +
        '<td style="text-align:right; white-space:nowrap;">' + actBtn + '</td>' +
      '</tr>';
    }).join('');
    return '<div data-ws-ledger-scroll="1" style="padding:12px; display:flex; flex-direction:column; gap:10px; overflow-y:auto; flex:1 1 auto;">' +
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

  function renderStandardLedger(state, emp, currentProj) {
    var tz = state.selectedTimezone || 'America/Los_Angeles';
    var now = Solari.Time.now();
    var logs = (state.workspaceLogs || []).filter(function (l) {
      return l && l.workflowId === currentProj.id && (Solari.Store.isSupervisorOrUp() || l.employeeId === emp.id);
    });
    var rows = logs.map(function (l) {
      var stCls = l.status === 'Completed' || l.status === 'Submitted' ? 'status-in' : 'status-break';
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(l.caseNumber) + '</strong></td>' +
        '<td>' + esc(l.municipality || '—') + '</td>' +
        '<td class="tabular">' + (Number(l.handlingSec) > 0 ? formatMmSs(l.handlingSec) : '—') + '</td>' +
        '<td><span class="status-pill ' + stCls + '">' + esc(l.status) + '</span></td>' +
        '<td class="tabular">' + esc(Solari.Time.formatTimeInZone(l.createdAt || now, tz, false)) + '</td>' +
        '<td>' + esc(l.notes || '—') + '</td>' +
        '<td><button type="button" class="btn-ghost btn-xs danger-text" data-action="ws-delete-log" data-log-id="' + esc(l.id) + '">Remove</button></td>' +
      '</tr>';
    }).join('');
    return '<div data-ws-ledger-scroll="1" style="padding:12px; display:flex; flex-direction:column; gap:10px; overflow-y:auto; flex:1 1 auto;">' +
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
    var isUsBrowserWf = isFinalInsp || currentProj.id === 'ipermit-permit-application';
    var isFiOutbound = isFinalInsp && wsUi.fiSubWorkflow === 'outbound';
    var usBrowserCfg = (Solari.Store && Solari.Store.getUsPortalBrowserConfig)
      ? Solari.Store.getUsPortalBrowserConfig()
      : { enabled: false, browserUrl: '', regionLabel: 'US-West (California)', provider: 'Kasm Workspaces Free (US Chrome)' };
    var resolvedSeat = (Solari.Store && Solari.Store.resolveUsBrowserUrlForEmployee)
      ? Solari.Store.resolveUsBrowserUrlForEmployee(emp)
      : { url: usBrowserCfg.browserUrl, seatLabel: '', isDedicated: false };
    var effectiveUsUrl = (resolvedSeat && resolvedSeat.url) || usBrowserCfg.browserUrl;
    var usBrowserActive = Boolean(usBrowserCfg.enabled && effectiveUsUrl);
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

    var sopSteps = isInv
      ? ((Solari.Data && Solari.Data.INVOICING_SOP) || [])
      : (((Solari.Data && Solari.Data.WORKSPACE_PLAYBOOKS && Solari.Data.WORKSPACE_PLAYBOOKS[currentProj.id] && Solari.Data.WORKSPACE_PLAYBOOKS[currentProj.id].steps) || [
          'Open client queue and verify intake completeness.',
          'Cross-check rates, permits, or municipal checklist.',
          'Validate quality standards & required attachments.',
          'Submit disposition via Operations Hub footer to record AHT.'
        ]));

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
          return j && (!Solari.Store.isCaliforniaAssignedCityRow || Solari.Store.isCaliforniaAssignedCityRow(j.streetAddress, j.assignedCity));
        })
      : [];
    var fiObQueuedTotal = isFiOutbound
      ? fiAllCaJobs.filter(function (j) { return Number(j.numberOfCalls || 0) === 0 && (String(j.queueStatus || 'Queued') === 'Queued' || j.queueStatus === 'In Progress'); }).length
      : (state.fiOutboundQueue || []).filter(function (j) { return j && Number(j.numberOfCalls || 0) === 0 && (String(j.queueStatus || 'Queued') === 'Queued' || j.queueStatus === 'In Progress'); }).length;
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
            '<div style="font-weight:700; font-size:13.5px;">Ready for Next California Outbound Call (' + fiObFiltered.length + ' in filter)</div>' +
            '<div class="muted" style="font-size:11.5px;">Click Claim Next to pull the next 0-call CA job and copy its Job # into iPermit Pro &amp; RingCentral.</div>' +
            '<button type="button" class="btn btn-primary btn-sm" data-action="ws-fi-ob-claim-next">⚡ Claim Next CA Job (0 Calls) &rarr;</button>' +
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
      : '<form id="form-ws-log" style="display:flex; flex-direction:column; gap:9px;">' +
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
        '</form>';

    var dispFooterHtml = isInv
      ? '<div class="mc-disp-grid mc-disp-grid-4">' +
          '<button type="button" class="mc-disp-btn mc-disp-green" data-action="ws-mc-submit-disp" data-disp="Invoiced">&#10003; Invoiced</button>' +
          '<button type="button" class="mc-disp-btn mc-disp-red" data-action="ws-mc-submit-disp" data-disp="On Hold">&#9208; On Hold</button>' +
          '<button type="button" class="mc-disp-btn mc-disp-amber" data-action="ws-mc-flag-review" title="Record & flag this important Job ID for review in Operations Hub and EOD email">&#128681; Flag for Review</button>' +
          '<button type="button" class="mc-disp-btn mc-disp-indigo" data-action="ws-mc-submit-disp" data-disp="Fees in Ext — Needs Review">&#9873; Fees in Ext</button>' +
        '</div>'
      : (isFiOutbound
          ? '<div class="mc-disp-grid-5">' +
              '<button type="button" class="mc-disp-btn mc-disp-green" data-action="ws-fi-ob-disp" data-disp="Scheduled">&#10003; Scheduled</button>' +
              '<button type="button" class="mc-disp-btn mc-disp-indigo" data-action="ws-fi-ob-disp" data-disp="VM + Text Sent">📞 VM + Text</button>' +
              '<button type="button" class="mc-disp-btn mc-disp-amber-solid" data-action="ws-fi-ob-disp" data-disp="Callback / Follow-Up">🔁 Callback</button>' +
              '<button type="button" class="mc-disp-btn mc-disp-red" data-action="ws-fi-ob-disp" data-disp="Hold / Not Ready">&#9888; Hold</button>' +
              '<button type="button" class="mc-disp-btn mc-disp-slate" data-action="ws-fi-ob-disp" data-disp="No Answer">&#10005; No Answer</button>' +
            '</div>'
          : '<div class="mc-disp-grid">' +
              '<button type="button" class="mc-disp-btn mc-disp-green" data-action="ws-mc-submit-disp" data-disp="Completed">&#10003; Completed</button>' +
              '<button type="button" class="mc-disp-btn mc-disp-indigo" data-action="ws-mc-submit-disp" data-disp="Submitted">&#8635; Submitted</button>' +
              '<button type="button" class="mc-disp-btn mc-disp-red" data-action="ws-mc-submit-disp" data-disp="Exception / Hold">&#8855; Exception / Hold</button>' +
            '</div>');

    var totalLedgerCount = isInv
      ? (state.invoicingTracker || []).length
      : (isFiOutbound
          ? fiAllCaJobs.length
          : (state.workspaceLogs || []).filter(function (l) { return l && l.workflowId === currentProj.id; }).length);

    var rightPaneHtml = '';
    if (wsUi.widthMode !== 'full') {
      var activePortalObj = portals.find(function (p) { return p.url === wsUi.activePortalUrl; }) || portals[0] || {};
      var dockedBodyHtml = '';
      if (wsUi.rightMode === 'us-browser') {
        if (usBrowserActive) {
          dockedBodyHtml =
            '<div style="padding:7px 12px; background:#eff6ff; border-bottom:1px solid #bfdbfe; font-size:11.5px; color:#1e3a8a; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; flex-shrink:0;">' +
              '<span>🇺🇸 <strong>' + esc((resolvedSeat && resolvedSeat.seatLabel) || 'Live US Chrome Session') + '</strong> · ' + esc(usBrowserCfg.regionLabel) + ' (' + esc(usBrowserCfg.provider) + ') — Isolated per-agent US browser.</span>' +
              '<div style="display:flex; gap:6px; align-items:center;">' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-us-browser-reload">&#8635; Reload Frame</button>' +
                '<button type="button" class="btn btn-primary btn-xs" data-action="ws-us-browser-popout">&#8599; Pop Out US Browser</button>' +
                (Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp()
                  ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-us-browser-config">⚙ Settings</button>'
                  : '') +
              '</div>' +
            '</div>' +
            '<iframe id="mc-us-browser-iframe" class="mc-portal-iframe" src="' + esc(effectiveUsUrl) + '" allow="clipboard-read; clipboard-write; fullscreen; microphone; camera" referrerpolicy="no-referrer-when-downgrade" title="US Remote Browser"></iframe>';
        } else {
          dockedBodyHtml =
            '<div class="mc-docked-wrap">' +
              '<div class="mc-docked-center" style="max-width:520px;">' +
                '<div class="mc-docked-icon">🇺🇸</div>' +
                '<div style="font-size:17px; font-weight:800; color:var(--text);">Embedded US Remote Browser Not Connected Yet</div>' +
                '<div style="margin:4px 0;">' + renderGeoBadgeHtml() + '</div>' +
                '<div style="font-size:12.5px; color:var(--text-muted); line-height:1.5;">Run a <strong>100% Free US Chrome session</strong> (Kasm Workspaces Community Edition on an Oracle Always Free US-West/East VM) and paste its HTTPS URL here so Final Inspection agents open US city portals straight inside Solari ERP without installing a VPN on their laptops.</div>' +
                '<div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:center; margin-top:4px;">' +
                  (Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp()
                    ? '<button type="button" class="btn btn-primary btn-sm" data-action="ws-us-browser-config">⚙ Connect US Remote Browser URL</button>'
                    : '<span class="status-pill status-out">Ask an Admin / Supervisor to connect the Kasm US Browser URL</span>') +
                  '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-launch-docked">&#8599; Open City Portal Side-by-Side</button>' +
                '</div>' +
                '<div class="mc-portal-switcher" style="text-align:left; width:100%;">' +
                  '<div style="font-size:10.5px; font-weight:800; letter-spacing:0.05em; color:var(--text-muted); margin-bottom:6px;">FREE CHROME FALLBACK + FI02 PORTAL RULE (SEC 11)</div>' +
                  '<div style="font-size:11.5px; color:var(--text-secondary); line-height:1.45; margin-bottom:8px;">While setting up your free US Chrome server, agents can install a free Chrome-only US extension (<strong>Windscribe Free</strong> 10GB/mo w/ manual US-East/West + Tyler bypass list, or <strong>Proton VPN Free</strong> unlimited). Per FI02 Sec 11, disable VPN on <strong>Tyler portals (HTTP 403)</strong>.</div>' +
                  '<div style="display:flex; flex-wrap:wrap; gap:6px;">' +
                    '<a class="btn btn-secondary btn-xs" href="https://chromewebstore.google.com/detail/windscribe-free-proxy-and/hnmpcagpplmpfojmgmnngilcnanddlhb" target="_blank" rel="noopener noreferrer">↗ Windscribe Chrome Ext (Free US)</a>' +
                    '<a class="btn btn-secondary btn-xs" href="https://chromewebstore.google.com/detail/proton-vpn-fast-secure-vp/jplgfhpmjnbigmhklmmbgecoobifkmpa" target="_blank" rel="noopener noreferrer">↗ Proton VPN Chrome Ext (Free)</a>' +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</div>';
        }
      } else if (wsUi.rightMode === 'ledger') {
        dockedBodyHtml = isInv
          ? renderInvoicingLedger(state)
          : (isFiOutbound ? renderFiOutboundLedger(state, emp) : renderStandardLedger(state, emp, currentProj));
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
              '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="client-reporting">📊 Client Reporting →</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      }

      rightPaneHtml = '<section class="mc-pane">' +
        '<div class="mc-browser-bar">' +
          '<div class="mc-url-box tabular" title="' + esc(wsUi.rightMode === 'us-browser' && usBrowserActive ? effectiveUsUrl : wsUi.activePortalUrl) + '">' + esc(wsUi.rightMode === 'us-browser' ? (usBrowserActive ? effectiveUsUrl : 'https://us-browser.solaristaffing.net (US Chrome Setup)') : (wsUi.activePortalUrl || 'https://one.zoho.com/...')) + '</div>' +
          '<select id="ws-mc-right-mode" class="select" style="width:auto; padding:4px 8px; font-size:12px;">' +
            '<option value="us-browser"' + (wsUi.rightMode === 'us-browser' ? ' selected' : '') + '>🇺🇸 US Remote Browser (Kasm US Chrome)</option>' +
            '<option value="docked"' + (wsUi.rightMode === 'docked' ? ' selected' : '') + '>Docked Right-Half Window (Recommended)</option>' +
            '<option value="embed"' + (wsUi.rightMode === 'embed' ? ' selected' : '') + '>Embedded Right Pane Frame</option>' +
            '<option value="ledger"' + (wsUi.rightMode === 'ledger' ? ' selected' : '') + '>Tracker Ledger (' + totalLedgerCount + ' Records)</option>' +
          '</select>' +
          '<button type="button" class="btn btn-primary btn-xs" data-action="ws-mc-launch-docked">↗ Snap Right Half</button>' +
        '</div>' +
        dockedBodyHtml +
      '</section>';
    }

    var splitCls = 'mc-split mc-w-' + wsUi.widthMode + ' mc-h-' + wsUi.heightMode;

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
            '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="client-reporting" title="Open Client Reporting">📊 Reporting</button>' +
          '</div>' +
        '</div>' +

        '<div class="mc-toolbar-strip">' +
          (isFinalInsp
            ? '<div class="mc-seg-group">' +
                '<label for="ws-fi-subworkflow" style="color:var(--text-muted); font-weight:700;">Workflow:</label>' +
                '<select id="ws-fi-subworkflow" class="select" style="width:auto; padding:3px 8px; font-size:11.5px; font-weight:600;">' +
                  '<option value="standard"' + (wsUi.fiSubWorkflow !== 'outbound' ? ' selected' : '') + '>Standard Final Inspection</option>' +
                  '<option value="outbound"' + (wsUi.fiSubWorkflow === 'outbound' ? ' selected' : '') + '>📞 Outbound Call Queue — CA (0 Calls · ' + fiObQueuedTotal + ' left)</option>' +
                '</select>' +
              '</div>'
            : '') +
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
          (isFiOutbound
            ? fiOutboundFormHtml
            : ('<div class="mc-ref-box">' +
            '<label class="form-label" for="' + (isInv ? 'ws-inv-job' : 'ws-case-num') + '" style="margin:0;">' + (isInv ? 'Zoho Job ID * &amp; Invoice # (Recorded to Client Reporting)' : 'Case / Permit / Reference # *') + '</label>' +
            '<div class="mc-ref-row">' +
              (isInv
                ? '<input id="ws-inv-job" class="input tabular" type="text" placeholder="Zoho Job ID (e.g., 2278550)..." required />' +
                  '<input id="ws-inv-qb" class="input tabular" type="text" style="max-width:190px;" placeholder="Invoice # (e.g., 734810)" aria-label="Invoice Number" />'
                : '<input id="ws-case-num" class="input tabular" type="text" placeholder="Paste Case / Permit # (e.g., PERM-2026-4418)..." required />') +
              '<button type="button" class="btn btn-secondary btn-xs" style="white-space:nowrap;" data-action="ws-mc-complete-next">' + (isInv ? 'Invoiced &amp; Next' : 'Complete &amp; Next') + '</button>' +
            '</div>' +
            '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; font-size:11.5px;">' +
              '<button type="button" class="btn-ghost btn-xs" data-action="ws-mc-copy-instance">Quick Copy: <code class="tabular">instanceId: ' + esc(wsUi.instanceId) + '</code></button>' +
              (isClockedHere
                ? '<span class="status-pill status-in" style="font-size:10.5px;"><span class="dot"></span>Shift Segment Active</span>'
                : '<button type="button" class="btn btn-emerald btn-xs" data-action="ws-clock-switch" data-wf-id="' + esc(currentProj.id) + '">' + (openShift ? 'Switch Segment Here' : 'Clock In Here') + '</button>') +
            '</div>' +
            ((isInv && wsUi.lastRecordedBanner)
              ? '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:6px 9px; border-radius:7px; background:#ecfdf5; border:1px solid #a7f3d0; font-size:11.5px; color:#065f46;">' +
                  '<span>&#10003; Recorded <strong>Job #' + esc(wsUi.lastRecordedBanner.jobId) + '</strong> (' + esc(wsUi.lastRecordedBanner.status) + (wsUi.lastRecordedBanner.needsReview ? ' · &#128681; Flagged Review' : '') + ')</span>' +
                  '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="client-reporting">&#128202; View in Reporting &rarr;</button>' +
                '</div>'
              : '') +
          '</div>')) +

          '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; font-size:11.5px;">' +
            '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
              '<strong>SOP CHEAT-SHEET</strong>' +
              '<button type="button" class="btn-ghost btn-xs" data-action="ws-mc-toggle-sop">' + (wsUi.sopVisible ? 'Hide ▾' : 'Show ▸') + '</button>' +
              '<span class="status-pill status-billable tabular" style="font-size:10.5px;">Daily Target (' + wsUi.dailyTarget + '): ' + batchCount + ' / ' + wsUi.dailyTarget + '</span>' +
              '<button type="button" class="btn-ghost btn-xs" data-action="ws-mc-reset-batch">Reset Batch</button>' +
            '</div>' +
            '<div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">' +
              (isUsBrowserWf ? renderGeoBadgeHtml() : '') +
              (isUsBrowserWf ? '<button type="button" class="btn ' + (wsUi.rightMode === 'us-browser' ? 'btn-emerald' : 'btn-secondary') + ' btn-xs" data-action="ws-mc-view-us-browser">🇺🇸 US Browser</button>' : '') +
              (isUsBrowserWf && Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp()
                ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-us-browser-config">⚙ Configure US Browser</button>'
                : '') +
              (currentProj.id === 'ipermit-final-inspection'
                ? '<button type="button" class="btn btn-primary btn-xs" data-view-jump="fi-simulator">🎓 FI02 Simulator &amp; AI Coach</button>'
                : '<button type="button" class="btn btn-secondary btn-xs" style="background:#fff7ed; color:#9a3412; border-color:#fed7aa;" data-action="ws-mc-toggle-sop">📋 SLA &amp; SOP Guide</button>') +
            '</div>' +
          '</div>' +

          (wsUi.sopVisible
            ? '<div class="mc-sop-card">' +
                '<div style="font-weight:800; font-size:11px; text-transform:uppercase; letter-spacing:0.04em; margin-bottom:5px;">SOP QUICK REMINDER (' + esc(currentProj.name.toUpperCase()) + ')</div>' +
                sopQuickHtml +
              '</div>' +
              '<div class="mc-sla-banner">&#9201; Same-Day Production SLA: Verify Zoho Standard View Price List &amp; QBO billing emails; target <= 5.0m AHT per item.</div>'
            : '') +

          '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
            '<span style="font-size:11.5px; color:var(--text-muted); font-weight:600;">Portals &amp; Tools:</span>' +
            portalLinksHtml +
          '</div>' +

          (isFiOutbound ? '' : '<div class="mc-sla-monitor">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">' +
              '<strong style="font-size:12px; color:#9a3412;">&#9201; ' + esc(currentProj.client) + ' Live SLA Monitor:</strong>' +
              '<span id="ws-sla-live-text" class="status-pill status-in tabular" style="font-size:11px;">' + esc(formatSlaStatus(elapsedSec)) + '</span>' +
            '</div>' +
            (isInv
              ? '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
                  '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-preset" data-preset="std-invoice">Standard Invoice Preset</button>' +
                  '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-mc-preset" data-preset="fees-ext">⚠️ Fees in Ext Preset (Jen Review)</button>' +
                '</div>'
              : '') +
          '</div>' +

          '<div style="border:1px solid var(--border); border-radius:10px; overflow:hidden;">' +
            '<button type="button" data-action="ws-mc-toggle-capture" style="width:100%; display:flex; justify-content:space-between; align-items:center; padding:9px 12px; background:var(--surface-subtle); border:none; font-weight:700; font-size:12.5px; color:var(--text); cursor:pointer;">' +
              '<span>&#9881; 1. Workflow Data Capture (' + (isInv ? '7 Fields + QA Checks' : 'Production Fields') + ')</span>' +
              '<span>' + (wsUi.captureOpen ? '▾' : '▸') + '</span>' +
            '</button>' +
            (wsUi.captureOpen ? '<div style="padding:10px 12px;">' + formHtml + '</div>' : '') +
          '</div>') +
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
    startMission: startMission,
    exitMission: exitMission,
    selectWorkflow: function (wfId) { return startMission(wfId); },
    getSelectedWorkflowId: function () { return wsUi.selectedWfId; },
    setFiSubWorkflow: function (mode) { wsUi.fiSubWorkflow = mode === 'outbound' ? 'outbound' : 'standard'; },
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
    getFilteredInvoicingRecords: getFilteredInvoicingRecords,
    fetchGeoStatus: fetchGeoStatus,
    getGeoStatus: function () { return Object.assign({}, wsUi.geoStatus); },
    setGeoStatus: function (g) { wsUi.geoStatus = Object.assign({}, wsUi.geoStatus, g || {}); },
    renderUsBrowserConfigModalHtml: renderUsBrowserConfigModalHtml
  };
})(window);
