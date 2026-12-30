(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var STORAGE_KEY = global.SOLARI_STORAGE_KEY || 'solari_workforce_state_v1';

  var DIRTY_SHIFTS_STORAGE_KEY = STORAGE_KEY + ':dirty_shifts';
  var DEFAULT_PLATFORM_TZ = 'America/Los_Angeles';
  var state = null;
  var listeners = [];
  var actionListeners = [];
  var cloudTokenProvider = null;
  var cloudProfile = null;
  var cloudPushTimer = null;
  var cloudPushRetryTimer = null;
  var cloudPushRetryCount = 0;
  var cloudPushNeedsRetry = false;
  var cloudPushInFlight = false;
  var cloudPushQueued = false;
  var cloudFetchInFlight = false;
  var cloudUserSynced = false;
  var cloudUserSyncInFlight = false;
  var suppressCloudPush = false;
  var pendingDeletedEmployeeIds = [];
  var pendingDeletedShiftIds = [];
  var pendingDeletedScheduleIds = [];
  var pendingDeletedInvoicingIds = [];
  var pendingDeletedWorkspaceLogIds = [];
  var pendingDeletedFiOutboundIds = [];
  var pendingDeletedCandidateIds = [];
  var pendingDeletedRequisitionIds = [];
  var seenNotificationIds = {};
  var dirtyShiftIds = {};
  var dirtyInvoicingIds = {};
  var dirtyFiOutboundIds = {};
  var dirtyWorkspaceLogIds = {};
  var dirtyCandidateIds = {};
  var dirtyRequisitionIds = {};
  var dirtyFullSync = false;
  var lastServerUpdatedAt = '';
  var recentLocalShifts = {};
  var localStateMutationSeq = 0;
  var lastRemoteSignature = '';
  var userInitiatedClockOutMap = {};
  var lastLocalStatusActionMs = 0;
  var lastRemoteStatusAlertStamp = {};
  var lastTimeclockAttempt = null;
  var lastSyncFailureAlertAt = 0;
  var syncFailureAlertSent = false;

  function recordTimeclockAttempt(employeeId, actionLabel, detail, shiftId) {
    var s = state || null;
    var emp = s && Array.isArray(s.employees) ? s.employees.find(function (e) { return e && e.id === employeeId; }) : null;
    lastTimeclockAttempt = {
      employeeId: employeeId || '',
      employeeName: (emp && emp.name) || employeeId || 'Team Member',
      actionLabel: String(actionLabel || 'Status / Punch Update'),
      detail: String(detail || ''),
      shiftId: shiftId || '',
      at: nowMs()
    };
  }

  function appendShiftStatusEvent(shift, type, label, detail, actorName) {
    if (!shift) return;
    shift.statusEvents = Array.isArray(shift.statusEvents) ? shift.statusEvents : [];
    shift.statusEvents.push({
      id: uid('sevt'),
      type: String(type || 'status'),
      label: String(label || 'Update'),
      detail: String(detail || ''),
      actor: String(actorName || ''),
      at: nowMs()
    });
    if (shift.statusEvents.length > 200) {
      shift.statusEvents = shift.statusEvents.slice(-200);
    }
  }

  function logFailedTimeclockAction(employeeId, reason, contextDetail) {
    var s = getState();
    var emp = (s.employees || []).find(function (e) { return e && e.id === employeeId; }) || getActiveEmployee();
    var empName = (emp && emp.name) || employeeId || 'Team Member';
    var msg = empName + ': ' + reason + (contextDetail ? (' (' + contextDetail + ')') : '');
    s.auditTrail = Array.isArray(s.auditTrail) ? s.auditTrail : [];
    s.auditTrail.unshift({
      id: uid('aud-fail'),
      employeeId: (emp && emp.id) || employeeId || '',
      action: 'Timeclock / Status Change Failed',
      detail: msg,
      actor: 'Solari System Monitor',
      at: nowMs()
    });
    if (s.auditTrail.length > 250) s.auditTrail.length = 250;
    save();
    reportSentinelAlert({
      type: 'failed_status_change',
      employeeId: (emp && emp.id) || employeeId || '',
      employeeName: empName,
      employeeEmail: (emp && emp.email) || '',
      title: 'Failed Timeclock / Status Change · ' + empName,
      message: msg,
      detail: msg
    });
    notifyListeners();
  }
  function savePersistedDirtyShifts() {
    try {
      if (!global.localStorage) return;
      var keys = Object.keys(dirtyShiftIds || {});
      if (!keys.length) {
        global.localStorage.removeItem(DIRTY_SHIFTS_STORAGE_KEY);
      } else {
        global.localStorage.setItem(DIRTY_SHIFTS_STORAGE_KEY, JSON.stringify(dirtyShiftIds));
      }
    } catch (e) {}
  }
  function loadPersistedDirtyShifts() {
    try {
      if (!global.localStorage) return;
      var raw = global.localStorage.getItem(DIRTY_SHIFTS_STORAGE_KEY);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      var cutoff = Date.now() - 24 * 3600000;
      Object.keys(parsed).forEach(function (sid) {
        var ts = Number(parsed[sid]) || 0;
        if (sid && ts > cutoff) {
          dirtyShiftIds[sid] = Math.max(Number(dirtyShiftIds[sid]) || 0, ts);
        }
      });
    } catch (e) {}
  }
  function markShiftDirty(sh) {
    if (!sh || !sh.id) return sh;
    var prevTs = Number(sh.updatedAt) || 0;
    sh.updatedAt = Math.max(nowMs(), prevTs + 1);
    dirtyShiftIds[sh.id] = sh.updatedAt;
    savePersistedDirtyShifts();
    recentLocalShifts[sh.id] = { expiresAt: Date.now() + 90000, updatedAt: sh.updatedAt };
    localStateMutationSeq++;
    return sh;
  }
  function markCandidateDirty(c) {
    if (!c || !c.id) return c;
    c.updatedAt = nowMs();
    dirtyCandidateIds[c.id] = c.updatedAt;
    return c;
  }
  function markRequisitionDirty(r) {
    if (!r || !r.id) return r;
    r.updatedAt = nowMs();
    dirtyRequisitionIds[r.id] = r.updatedAt;
    return r;
  }
  function markFullSyncDirty() {
    dirtyFullSync = true;
    localStateMutationSeq++;
  }
  var cloudSyncStatus = { state: 'idle', lastSyncedAt: null, error: null };
  var crossWindowChannel = null;
  var windowInstanceId = 'win-' + Math.random().toString(36).slice(2, 8);

  function broadcastCrossWindowSync(reason, detail) {
    try {
      if (!crossWindowChannel && typeof global.BroadcastChannel === 'function') {
        crossWindowChannel = new global.BroadcastChannel('solari_chat_sync_' + STORAGE_KEY);
      }
      if (crossWindowChannel) {
        crossWindowChannel.postMessage({
          originId: windowInstanceId,
          reason: reason || 'sync',
          detail: detail || null,
          at: Date.now()
        });
      }
    } catch (e) {
      // ignore BroadcastChannel errors
    }
  }

  function reloadFromLocalStorageForSync() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var parsed = normalizeState(JSON.parse(raw));
      var prevActiveId = (state && state.activeEmployeeId) || parsed.activeEmployeeId;
      var activeEmp = (parsed.employees || []).find(function (e) { return e.id === prevActiveId; }) || (parsed.employees || [])[0];
      var targetId = activeEmp ? activeEmp.id : prevActiveId;

      var newlyArrived = (parsed.notifications || []).filter(function (n) {
        if (!n || n.read || seenNotificationIds[n.id]) return false;
        return n.employeeId === targetId && (n.channel === 'Team Chat Mention' || n.channel === 'Team Chat DM');
      });
      (parsed.notifications || []).forEach(function (n) {
        if (n && n.id) seenNotificationIds[n.id] = true;
      });

      parsed.activeEmployeeId = targetId;
      state = parsed;
      listeners.forEach(function (fn) {
        try { fn(state); } catch (e) {}
      });

      if (newlyArrived.length && Solari.UI && typeof Solari.UI.notifyDesktop === 'function') {
        newlyArrived.slice(0, 2).forEach(function (n) {
          Solari.UI.notifyDesktop(n.title || 'Solari Team Chat', n.message || '', {
            channel: n.chatChannel || 'general',
            messageId: n.messageId || '',
            tag: n.id
          });
        });
      }
    } catch (e) {
      // ignore cross-window sync parse errors
    }
  }

  function initCrossWindowSync() {
    try {
      if (typeof global.BroadcastChannel === 'function' && !crossWindowChannel) {
        crossWindowChannel = new global.BroadcastChannel('solari_chat_sync_' + STORAGE_KEY);
        crossWindowChannel.onmessage = function (ev) {
          if (ev && ev.data && ev.data.originId === windowInstanceId) return;
          reloadFromLocalStorageForSync();
        };
      }
    } catch (e) {}
    if (global.addEventListener) {
      global.addEventListener('storage', function (ev) {
        if (ev && ev.key === STORAGE_KEY) {
          reloadFromLocalStorageForSync();
        }
      });
    }
  }
  var authenticatedEmployeeId = '';

  function nowMs() {
    return (Solari.Time && typeof Solari.Time.now === 'function') ? Solari.Time.now() : Date.now();
  }

  function uid(prefix) {
    return prefix + '-' + nowMs().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }

  function normalizeState(parsed) {
    var seed = Solari.Data.createSeedState();
    var arrayKeys = [
      'schedules', 'scheduleSwaps', 'announcements', 'clientTools', 'compensationRequests',
      'auditTrail', 'requisitions', 'candidates', 'contracts', 'workspaceLogs', 'simAttempts', 'chatChannels', 'chatMessages', 'slackImportHistory',
      'crmStages', 'crmDeals', 'workorders', 'customWorkflows', 'customClients', 'customSops', 'trainingResources',
      'deletedWorkflowIds', 'deletedShiftIds', 'deletedScheduleIds', 'deletedAnnouncementIds', 'deletedInvoicingIds', 'deletedWorkspaceLogIds',
      'deletedCandidateIds', 'deletedRequisitionIds', 'deletedFiOutboundIds',
      'customHolidays', 'deletedHolidayIds', 'executiveActivityLogs', 'invoicingTracker', 'fiOutboundQueue', 'eodEmailLogs',
      'timeclockModifications', 'payrollDisputes', 'payrollRuns', 'payslips', 'notifications',
      'invoiceArchive', 'deletedInvoiceArchiveIds',
      'opexSubscriptions', 'deletedOpexIds',
      'ledgerCorrectionRequests'
    ];
    arrayKeys.forEach(function (k) {
      if (!Array.isArray(parsed[k])) parsed[k] = seed[k] || [];
    });
    if (!parsed.opexSeeded && parsed.opexSubscriptions.length === 0) {
      parsed.opexSubscriptions = getDefaultOpexSubscriptions();
      parsed.opexSeeded = true;
    } else if (parsed.opexSubscriptions.length > 0 && !parsed.opexSeeded) {
      parsed.opexSeeded = true;
    }
    var defaultOpexMap = {};
    getDefaultOpexSubscriptions().forEach(function (d) { defaultOpexMap[d.id] = d; });
    parsed.opexSubscriptions = (parsed.opexSubscriptions || []).filter(Boolean).map(function (it) {
      var def = defaultOpexMap[it.id];
      var patched = it;
      if (def && !it.billingUrl && def.billingUrl) {
        patched = Object.assign({}, patched, { billingUrl: def.billingUrl });
      }
      if (def && !it.techType && def.techType) {
        patched = Object.assign({}, patched, { techType: def.techType });
      }
      if (!Array.isArray(patched.paymentHistory)) {
        patched = Object.assign({}, patched, { paymentHistory: [] });
      }
      return patched;
    });
    autoAdvancePaidOpexDueDates(parsed);
    (parsed.candidates || []).forEach(function (c) {
      if (c && c.applicantStatus === 'Rejected' && !c.archived && !c.manuallyUnarchived) {
        c.archived = true;
        c.archivedReason = 'Rejected';
        c.archivedAt = c.archivedAt || nowMs();
      }
    });
    if (isLegacyPlaceholderToolList(parsed.clientTools) && Solari.Data && Array.isArray(Solari.Data.DEFAULT_CLIENT_TOOLS)) {
      parsed.clientTools = JSON.parse(JSON.stringify(Solari.Data.DEFAULT_CLIENT_TOOLS));
    }
    parsed.notifications = parsed.notifications.filter(Boolean).map(function (n) {
      var ts = Number(n.dispatchedAt != null ? n.dispatchedAt : (n.at != null ? n.at : NaN));
      if (!Number.isFinite(ts)) ts = Date.now();
      n.dispatchedAt = ts;
      if (!n.dateKey) n.dateKey = Solari.Time.getDateKeyInZone(ts, 'America/New_York');
      return n;
    });
    if (!parsed.chatChannels.some(function (c) { return c && c.slug === 'general'; })) {
      parsed.chatChannels.unshift({
        id: 'ch-general', slug: 'general', name: 'general',
        description: 'Company-wide announcements and shift handoffs',
        topic: 'Company-Wide', isPrivate: false, source: 'solari', createdAt: nowMs()
      });
    }
    if (!parsed.chatChannels.some(function (c) { return c && c.slug === 'leadership'; })) {
      parsed.chatChannels.splice(1, 0, {
        id: 'ch-leadership', slug: 'leadership', name: 'leadership',
        description: 'Supervisors, Managers, HR, and Leadership coordination',
        topic: 'Supervisors & Managers+', isPrivate: true, leadOnly: true, source: 'solari', createdAt: nowMs()
      });
    }
    if (!parsed.chatChannels.some(function (c) { return c && c.slug === 'jobcorrections'; })) {
      parsed.chatChannels.push({
        id: 'ch-jobcorrections', slug: 'jobcorrections', name: 'jobcorrections',
        description: 'Operations Hub ledger correction requests (Supervisor, QA & up only)',
        topic: 'Ledger Correction Alerts', isPrivate: true, leadOnly: true, source: 'solari', createdAt: nowMs()
      });
    }
    if (parsed.deletedShiftIds.length && Array.isArray(parsed.shifts)) {
      var delShMap = {};
      parsed.deletedShiftIds.forEach(function (id) { delShMap[id] = true; });
      parsed.shifts = parsed.shifts.filter(function (sh) { return sh && !delShMap[sh.id]; });
    }
    if (parsed.deletedScheduleIds.length && Array.isArray(parsed.schedules)) {
      var delScMap = {};
      parsed.deletedScheduleIds.forEach(function (id) { delScMap[id] = true; });
      parsed.schedules = parsed.schedules.filter(function (sc) { return sc && !delScMap[sc.id]; });
    }
    if (parsed.deletedAnnouncementIds.length && Array.isArray(parsed.announcements)) {
      var delAnMap = {};
      parsed.deletedAnnouncementIds.forEach(function (id) { delAnMap[id] = true; });
      parsed.announcements = parsed.announcements.filter(function (an) { return an && !delAnMap[an.id]; });
    }
    if (parsed.deletedCandidateIds.length) {
      var delCandMap = {};
      parsed.deletedCandidateIds.forEach(function (id) { delCandMap[id] = true; });
      if (Array.isArray(parsed.candidates)) {
        parsed.candidates = parsed.candidates.filter(function (c) { return c && !delCandMap[c.id]; });
      }
      if (Array.isArray(parsed.contracts)) {
        parsed.contracts = parsed.contracts.filter(function (ctr) { return ctr && !delCandMap[ctr.candidateId]; });
      }
    }
    if (parsed.deletedRequisitionIds.length && Array.isArray(parsed.requisitions)) {
      var delReqMap = {};
      parsed.deletedRequisitionIds.forEach(function (id) { delReqMap[id] = true; });
      parsed.requisitions = parsed.requisitions.filter(function (r) { return r && !delReqMap[r.id]; });
    }
    syncRequisitionOpenings(null, parsed);
    syncCandidateTrainingArchives(parsed);
    normalizeAllContractsCeo(parsed);
    if (Array.isArray(parsed.employees)) {
      parsed.employees.forEach(function (e) {
        if (!e) return;
        var idLow = String(e.id || '').trim().toLowerCase();
        var codeUp = String(e.employeeId || '').trim().toUpperCase();
        var emLow = String(e.email || '').trim().toLowerCase();
        if (idLow === 'emp-mx6tfyfp-pcun' || emLow === 'jmansueto@solaristaffing.com') {
          e.assignedClient = 'Solari Staffing';
        }
        if (idLow === 'emp-jaypee' || codeUp === 'EMP-2026-0002' || emLow === 'zapanta.jaypee@gmail.com' || idLow === 'emp-mxe10j4y-9mrz' || emLow === 'zapantajp@gmail.com') {
          e.isDummy = true;
        }
      });
    }
    if (Array.isArray(parsed.announcements)) {
      parsed.announcements.forEach(function (an) {
        if (an && an.category === 'Message from the CEO') {
          an.category = 'Message from Executive';
        }
      });
    }
    var relCatalog = (Solari.Data && Array.isArray(Solari.Data.ERP_RELEASE_CATALOG)) ? Solari.Data.ERP_RELEASE_CATALOG : [];
    var delAnnSet = {};
    (parsed.deletedAnnouncementIds || []).forEach(function (id) { delAnnSet[id] = true; });
    var latestRel = relCatalog.length ? relCatalog[relCatalog.length - 1] : null;
    if (latestRel && !delAnnSet[latestRel.id]) {
      parsed.announcements.forEach(function (a) {
        if (a && (a.category === 'ERP Releases' || a.releaseId) && a.pinned) {
          a.pinned = false;
        }
      });
    }
    var baseRelTs = Date.UTC(2026, 11, 1, 8, 0, 0);
    relCatalog.forEach(function (rel, idx) {
      if (!rel || delAnnSet[rel.id]) return;
      var existingRel = parsed.announcements.find(function (a) {
        return a && (a.id === rel.id || (rel.releaseId && a.releaseId === rel.releaseId) || (a.title === rel.title && a.category === 'ERP Releases'));
      });
      var isLatestRel = Boolean(latestRel && rel.id === latestRel.id);
      var monotonicTs = Number(rel.createdAt) || (baseRelTs + idx * 3600000);
      if (!existingRel) {
        parsed.announcements.unshift(Object.assign({}, rel, {
          pinned: isLatestRel,
          createdAt: monotonicTs,
          updatedAt: Number(rel.updatedAt) || monotonicTs
        }));
      } else {
        existingRel.pinned = isLatestRel;
        if (!existingRel.createdAt) existingRel.createdAt = monotonicTs;
        if (!existingRel.updatedAt) existingRel.updatedAt = existingRel.createdAt;
      }
    });
    if ((!Array.isArray(parsed.invoicingTracker) || parsed.invoicingTracker.length === 0) && !parsed.invoicingSeedCleared) {
      var invSeed = (Solari.Data && Array.isArray(Solari.Data.INVOICING_TRACKER_SEED)) ? Solari.Data.INVOICING_TRACKER_SEED : [];
      parsed.invoicingTracker = invSeed.map(function (r) { return Object.assign({}, r); });
    }
    if (parsed.deletedInvoicingIds.length && Array.isArray(parsed.invoicingTracker)) {
      var delInvMap = {};
      parsed.deletedInvoicingIds.forEach(function (id) { delInvMap[id] = true; });
      parsed.invoicingTracker = parsed.invoicingTracker.filter(function (r) { return r && !delInvMap[r.id]; });
    }
    if (parsed.deletedWorkspaceLogIds.length && Array.isArray(parsed.workspaceLogs)) {
      var delWsMap = {};
      parsed.deletedWorkspaceLogIds.forEach(function (id) { delWsMap[id] = true; });
      parsed.workspaceLogs = parsed.workspaceLogs.filter(function (l) { return l && !delWsMap[l.id]; });
    }
    (parsed.invoicingTracker || []).forEach(function (r) {
      if (!r) return;
      if (!r.status || r.status === 'Completed') r.status = 'Invoiced';
      r.needsReview = Boolean(r.needsReview || r.heldForJenReview);
      r.reviewNote = String(r.reviewNote || '');
    });
    if ((!Array.isArray(parsed.fiOutboundQueue) || parsed.fiOutboundQueue.length === 0) && !parsed.fiOutboundSeedCleared) {
      var fiObSeed = (Solari.Data && Array.isArray(Solari.Data.FI_OUTBOUND_SEED)) ? Solari.Data.FI_OUTBOUND_SEED : [];
      parsed.fiOutboundQueue = fiObSeed.map(function (r) { return Object.assign({}, r); });
    }
    parsed.deletedFiOutboundIds = Array.isArray(parsed.deletedFiOutboundIds)
      ? parsed.deletedFiOutboundIds.filter(Boolean).slice(-1000)
      : [];
    var delObNormMap = {};
    parsed.deletedFiOutboundIds.forEach(function (id) { delObNormMap[String(id)] = true; });
    parsed.fiOutboundQueue = (parsed.fiOutboundQueue || []).filter(function (r) {
      if (!r || !r.jobNumber) return false;
      if (isExcludedRiversideRow(r)) return false;
      var rid = String(r.id || ('fi-ob-' + String(r.jobNumber).trim()));
      if (delObNormMap[rid] || delObNormMap['fi-ob-' + String(r.jobNumber).trim()]) return false;
      return Boolean(r.isArsFeatured || r.isBatchImported || isCaliforniaAssignedCityRow(r.streetAddress, r.assignedCity));
    });
    // Ensure featured ARS Outbound walkthrough jobs (Lake Forest Park WA, Seattle Rental, San Jose 3rd-Call) are available
    if (!parsed.fiOutboundSeedCleared && Solari.ArsOutbound && Array.isArray(Solari.ArsOutbound.FEATURED_QA_JOBS)) {
      var existingArsIds = {};
      parsed.fiOutboundQueue.forEach(function (j) { if (j && j.jobNumber) existingArsIds[String(j.jobNumber)] = true; });
      Solari.ArsOutbound.FEATURED_QA_JOBS.slice().reverse().forEach(function (fj) {
        if (fj && fj.jobNumber && !existingArsIds[String(fj.jobNumber)]) {
          parsed.fiOutboundQueue.unshift(Object.assign({}, fj));
        }
      });
    }
    if (!parsed.fiArsOutbound || typeof parsed.fiArsOutbound !== 'object' || Array.isArray(parsed.fiArsOutbound)) {
      parsed.fiArsOutbound = {
        dailyTarget: 25,
        sessionDispositions: [],
        workspaceSessions: [],
        rcLastPingAt: Date.now(),
        geminiPortalGuideCache: {}
      };
    } else {
      if (!Number(parsed.fiArsOutbound.dailyTarget)) parsed.fiArsOutbound.dailyTarget = 25;
      if (!Array.isArray(parsed.fiArsOutbound.sessionDispositions)) parsed.fiArsOutbound.sessionDispositions = [];
      if (!Array.isArray(parsed.fiArsOutbound.workspaceSessions)) parsed.fiArsOutbound.workspaceSessions = [];
      if (!Number(parsed.fiArsOutbound.rcLastPingAt)) parsed.fiArsOutbound.rcLastPingAt = Date.now();
      if (!parsed.fiArsOutbound.geminiPortalGuideCache || typeof parsed.fiArsOutbound.geminiPortalGuideCache !== 'object') {
        parsed.fiArsOutbound.geminiPortalGuideCache = {};
      }
    }
    if (!parsed.workflowOverrides || typeof parsed.workflowOverrides !== 'object' || Array.isArray(parsed.workflowOverrides)) {
      parsed.workflowOverrides = {};
    }
    if (!parsed.rolePermissionOverrides || typeof parsed.rolePermissionOverrides !== 'object' || Array.isArray(parsed.rolePermissionOverrides)) {
      parsed.rolePermissionOverrides = {};
    }
    if (!parsed.chatLastRead || typeof parsed.chatLastRead !== 'object' || Array.isArray(parsed.chatLastRead)) {
      parsed.chatLastRead = {};
    }
    if (!parsed.monthlyBillableApprovals || typeof parsed.monthlyBillableApprovals !== 'object' || Array.isArray(parsed.monthlyBillableApprovals)) {
      parsed.monthlyBillableApprovals = {};
    }
    if (!parsed.excessHourApprovals || typeof parsed.excessHourApprovals !== 'object' || Array.isArray(parsed.excessHourApprovals)) {
      parsed.excessHourApprovals = {};
    }
    if (!parsed.advanceInvoices || typeof parsed.advanceInvoices !== 'object' || Array.isArray(parsed.advanceInvoices)) {
      parsed.advanceInvoices = {};
    }
    if (!parsed.advanceInvoices['2026-12::iPermit']) {
      parsed.advanceInvoices['2026-12::iPermit'] = {
        invoiceNumber: 'IP-0002',
        invoiceDate: '2026-11-25',
        paymentDueDate: '2026-12-01',
        terms: 'Net 30 (Month-Ahead 40h/agent/wk)',
        billToCompany: 'iPermit USA',
        attention: 'Senior VP of Operations / Kim Jacoby',
        address: '31225 La Baya Drive, Suite 213, Westlake Village, CA 91362',
        billingEmail: 'meisenberg@ipermitusa.com',
        projectCreditHours: -75.5,
        projectCreditRate: 7.00,
        projectCreditNote: 'Prior-Month US Holidays & Absence Credit',
        staffLines: [
          { name: 'Final Inspections', ftes: 5, regularHours: 840, otHours: 0, rate: 7.00 },
          { name: 'Auditing', ftes: 1, regularHours: 168, otHours: 0, rate: 7.00 },
          { name: 'Permitting - Permits', ftes: 4, regularHours: 640, otHours: 0, rate: 7.00 },
          { name: 'Permitting - Mailing', ftes: 1, regularHours: 176, otHours: 0, rate: 7.00 }
        ],
        remittance: {
          beneficiary: 'SOLARI CALL CENTER MANAGEMENT SERVICES',
          bank: 'Wise US Inc, 108 W 13th St, Wilmington, DE, 19801, United States',
          account: '696207549721961',
          routing: '84009519',
          routingAch: '84009519',
          routingWire: '84009519',
          swift: 'TRWIUS35XXX',
          confirmEmail: 'daryl@solaristaffing.com'
        }
      };
    }
    if (!parsed.selectedTimezone) {
      parsed.selectedTimezone = DEFAULT_PLATFORM_TZ;
    }
    if (!parsed.integrations || typeof parsed.integrations !== 'object' || Array.isArray(parsed.integrations)) {
      parsed.integrations = {};
    }
    var rawEod = (parsed.integrations.eodReportConfig && typeof parsed.integrations.eodReportConfig === 'object')
      ? parsed.integrations.eodReportConfig
      : {};
    var contractBridgeUrlNorm = String(parsed.integrations.googleContractWebhookUrl || '').trim();
    parsed.integrations.googleContractSenderEmail = String(parsed.integrations.googleContractSenderEmail || 'jp@solaristaffing.com').trim() || 'jp@solaristaffing.com';
    var rawEodHookNorm = String(rawEod.eodEmailWebhookUrl || '').trim();
    if (contractBridgeUrlNorm && rawEodHookNorm === contractBridgeUrlNorm) {
      rawEodHookNorm = '';
    }
    var defaultEodRecips = ['jp@solaristaffing.com', 'jgallego@ipermitusa.com', 'jjacoby@ipermitusa.com', 'kjacoby@ipermitusa.com'];
    var rawRecips = Array.isArray(rawEod.recipients) && rawEod.recipients.length
      ? rawEod.recipients.map(function (e) { return String(e || '').trim().toLowerCase(); }).filter(function (e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e); })
      : defaultEodRecips.slice();
    var recipsVer = Number(rawEod.recipientsVersion || 0);
    if (recipsVer < 2 && !rawEod.recipientsCustomized) {
      ['jjacoby@ipermitusa.com', 'kjacoby@ipermitusa.com'].forEach(function (em) {
        if (!rawRecips.some(function (x) { return x.toLowerCase() === em; })) rawRecips.push(em);
      });
    }
    var tzVer = Number(rawEod.tzVersion || 0);
    var resolvedEodTz = String(rawEod.timezone || DEFAULT_PLATFORM_TZ).trim() || DEFAULT_PLATFORM_TZ;
    if (tzVer < 2 && (resolvedEodTz === 'America/New_York' || resolvedEodTz === 'Asia/Manila')) {
      resolvedEodTz = DEFAULT_PLATFORM_TZ;
    }
    parsed.integrations.eodReportConfig = {
      workflowId: 'ipermit-invoice',
      enabled: rawEod.enabled !== false,
      senderEmail: String(rawEod.senderEmail || 'jp@solaristaffing.com').trim() || 'jp@solaristaffing.com',
      recipients: rawRecips.length ? rawRecips : defaultEodRecips.slice(),
      recipientsVersion: Math.max(3, recipsVer || 3),
      recipientsCustomized: Boolean(rawEod.recipientsCustomized || recipsVer >= 3),
      tzVersion: 2,
      agentMatch: String(rawEod.agentMatch || 'Jeneza').trim() || 'Jeneza',
      sendHour: rawEod.sendHour !== undefined ? Number(rawEod.sendHour) : 17,
      timezone: resolvedEodTz,
      sendOnClockOut: rawEod.sendOnClockOut !== false,
      eodEmailWebhookUrl: rawEodHookNorm,
      useContractBridge: false,
      lastSentDateKey: String(rawEod.lastSentDateKey || ''),
      lastSentShiftId: String(rawEod.lastSentShiftId || '')
    };

    var rawFiEod = (parsed.integrations.fiEodReportConfig && typeof parsed.integrations.fiEodReportConfig === 'object')
      ? parsed.integrations.fiEodReportConfig
      : {};
    var rawFiHookNorm = String(rawFiEod.eodEmailWebhookUrl || '').trim();
    if (contractBridgeUrlNorm && rawFiHookNorm === contractBridgeUrlNorm) {
      rawFiHookNorm = '';
    }
    var defaultFiRecips = ['jp@solaristaffing.com', 'jmansueto@solaristaffing.com'];
    var rawFiRecips = Array.isArray(rawFiEod.recipients) && rawFiEod.recipients.length
      ? rawFiEod.recipients.map(function (e) { return String(e || '').trim().toLowerCase(); }).filter(function (e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e); })
      : defaultFiRecips.slice();
    parsed.integrations.fiEodReportConfig = {
      workflowId: 'ipermit-final-inspection',
      enabled: rawFiEod.enabled !== false,
      senderEmail: String(rawFiEod.senderEmail || 'jp@solaristaffing.com').trim() || 'jp@solaristaffing.com',
      recipients: rawFiRecips.length ? rawFiRecips : defaultFiRecips.slice(),
      recipientsVersion: Math.max(3, Number(rawFiEod.recipientsVersion || 3)),
      recipientsCustomized: Boolean(rawFiEod.recipientsCustomized || true),
      tzVersion: 2,
      agentMatch: String(rawFiEod.agentMatch || '').trim(),
      sendHour: rawFiEod.sendHour !== undefined ? Number(rawFiEod.sendHour) : 17,
      timezone: String(rawFiEod.timezone || DEFAULT_PLATFORM_TZ).trim() || DEFAULT_PLATFORM_TZ,
      sendOnClockOut: rawFiEod.sendOnClockOut !== false,
      eodEmailWebhookUrl: rawFiHookNorm,
      useContractBridge: false,
      lastSentDateKey: String(rawFiEod.lastSentDateKey || ''),
      lastSentShiftId: String(rawFiEod.lastSentShiftId || '')
    };

    var rawFiArsEod = (parsed.integrations.fiArsEodReportConfig && typeof parsed.integrations.fiArsEodReportConfig === 'object')
      ? parsed.integrations.fiArsEodReportConfig
      : {};
    var rawFiArsHookNorm = String(rawFiArsEod.eodEmailWebhookUrl || '').trim();
    if (contractBridgeUrlNorm && rawFiArsHookNorm === contractBridgeUrlNorm) {
      rawFiArsHookNorm = '';
    }
    var sharedFiRecips = parsed.integrations.fiEodReportConfig.recipients.slice();
    parsed.integrations.fiArsEodReportConfig = {
      workflowId: 'ipermit-final-inspection-ars',
      enabled: rawFiArsEod.enabled !== undefined ? Boolean(rawFiArsEod.enabled) : false,
      senderEmail: String(rawFiArsEod.senderEmail || parsed.integrations.fiEodReportConfig.senderEmail || 'jp@solaristaffing.com').trim() || 'jp@solaristaffing.com',
      recipients: sharedFiRecips,
      recipientsVersion: Math.max(3, Number(rawFiArsEod.recipientsVersion || 3)),
      recipientsCustomized: Boolean(parsed.integrations.fiEodReportConfig.recipientsCustomized || rawFiArsEod.recipientsCustomized),
      tzVersion: 2,
      agentMatch: String(rawFiArsEod.agentMatch || '').trim(),
      sendHour: rawFiArsEod.sendHour !== undefined ? Number(rawFiArsEod.sendHour) : (parsed.integrations.fiEodReportConfig.sendHour !== undefined ? Number(parsed.integrations.fiEodReportConfig.sendHour) : 17),
      timezone: String(rawFiArsEod.timezone || parsed.integrations.fiEodReportConfig.timezone || DEFAULT_PLATFORM_TZ).trim() || DEFAULT_PLATFORM_TZ,
      sendOnClockOut: rawFiArsEod.sendOnClockOut !== undefined ? Boolean(rawFiArsEod.sendOnClockOut) : false,
      eodEmailWebhookUrl: rawFiArsHookNorm,
      useContractBridge: false,
      lastSentDateKey: String(rawFiArsEod.lastSentDateKey || ''),
      lastSentShiftId: String(rawFiArsEod.lastSentShiftId || '')
    };
    var rawRc = (parsed.integrations.rocketChat && typeof parsed.integrations.rocketChat === 'object')
      ? parsed.integrations.rocketChat
      : {};
    parsed.integrations.rocketChat = {
      enabled: Boolean(rawRc.enabled),
      workspaceUrl: normalizeRocketChatUrl(rawRc.workspaceUrl || ''),
      defaultPath: String(rawRc.defaultPath || 'home').replace(/^\/+/, '').trim() || 'home',
      compactLayout: Boolean(rawRc.compactLayout),
      sentinelWebhookUrl: normalizeRocketChatUrl(rawRc.sentinelWebhookUrl || ''),
      videoRoomPrefix: String(rawRc.videoRoomPrefix || 'SolariStaffing').replace(/[^a-zA-Z0-9_-]/g, '') || 'SolariStaffing',
      updatedAt: String(rawRc.updatedAt || '')
    };
    var rawLeavePolicy = (parsed.integrations.leavePolicy && typeof parsed.integrations.leavePolicy === 'object')
      ? parsed.integrations.leavePolicy
      : {};
    var rawNotice = rawLeavePolicy.ptoAdvanceNoticeDays !== undefined ? Number(rawLeavePolicy.ptoAdvanceNoticeDays) : 14;
    parsed.integrations.leavePolicy = {
      allowSickBackfileInCutoff: rawLeavePolicy.allowSickBackfileInCutoff !== false,
      ptoAdvanceNoticeDays: (!isNaN(rawNotice) && rawNotice >= 0) ? Math.floor(rawNotice) : 14,
      updatedAt: String(rawLeavePolicy.updatedAt || '')
    };
    var rawOpexAlert = (parsed.integrations.opexAlertConfig && typeof parsed.integrations.opexAlertConfig === 'object')
      ? parsed.integrations.opexAlertConfig
      : {};
    var rawAlertDays = rawOpexAlert.daysBeforeDue !== undefined ? Number(rawOpexAlert.daysBeforeDue) : 5;
    parsed.integrations.opexAlertConfig = {
      enabled: rawOpexAlert.enabled !== false,
      daysBeforeDue: (!isNaN(rawAlertDays) && rawAlertDays >= 1) ? Math.min(30, Math.floor(rawAlertDays)) : 5,
      updatedAt: String(rawOpexAlert.updatedAt || '')
    };
    var rawOffb = (parsed.integrations.offboardingConfig && typeof parsed.integrations.offboardingConfig === 'object')
      ? parsed.integrations.offboardingConfig
      : {};
    var defaultIpermitOffb = {
      clientName: 'iPermit',
      enabled: true,
      senderEmail: 'jp@solaristaffing.com',
      recipients: ['jjacoby@ipermitusa.com', 'kjacoby@ipermitusa.com', 'jgallego@ipermitusa.com'],
      ccEmails: ['jp@solaristaffing.com', 'jmansueto@solaristaffing.com', 'daryl@solaristaffing.com'],
      webhookUrl: '',
      accounts: [
        'OneArxcis Portal',
        'Microsoft (Outlook and Teams)',
        'iPermit Pro',
        'Zoho',
        'Ring Central'
      ]
    };
    var rawByClient = (rawOffb.byClient && typeof rawOffb.byClient === 'object') ? rawOffb.byClient : {};
    var normalizedByClient = {};
    Object.keys(rawByClient).forEach(function (ck) {
      var entry = rawByClient[ck];
      if (!entry || typeof entry !== 'object') return;
      normalizedByClient[ck] = {
        clientName: String(entry.clientName || ck),
        enabled: entry.enabled !== false,
        senderEmail: String(entry.senderEmail || 'jp@solaristaffing.com').trim() || 'jp@solaristaffing.com',
        recipients: Array.isArray(entry.recipients) ? entry.recipients.map(function (e) { return String(e || '').trim().toLowerCase(); }).filter(function (e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e); }) : [],
        ccEmails: Array.isArray(entry.ccEmails) ? entry.ccEmails.map(function (e) { return String(e || '').trim().toLowerCase(); }).filter(function (e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e); }) : [],
        webhookUrl: String(entry.webhookUrl || '').trim(),
        accounts: Array.isArray(entry.accounts) ? entry.accounts.map(function (a) { return String(a || '').trim(); }).filter(Boolean) : []
      };
    });
    if (!normalizedByClient['iPermit']) {
      normalizedByClient['iPermit'] = Object.assign({}, defaultIpermitOffb, {
        recipients: defaultIpermitOffb.recipients.slice(),
        ccEmails: defaultIpermitOffb.ccEmails.slice(),
        accounts: defaultIpermitOffb.accounts.slice()
      });
    }
    parsed.integrations.offboardingConfig = {
      byClient: normalizedByClient
    };
    var rawUs = (parsed.integrations.usPortalBrowser && typeof parsed.integrations.usPortalBrowser === 'object')
      ? parsed.integrations.usPortalBrowser
      : {};
    var rawSeatUrls = (rawUs.seatUrls && typeof rawUs.seatUrls === 'object' && !Array.isArray(rawUs.seatUrls)) ? rawUs.seatUrls : {};
    var cleanSeatUrls = {};
    Object.keys(rawSeatUrls).forEach(function (empId) {
      var u = normalizeUsBrowserUrl(rawSeatUrls[empId] || '');
      if (empId && u) cleanSeatUrls[empId] = u;
    });
    var cleanSeatPool = Array.isArray(rawUs.seatPool)
      ? rawUs.seatPool.map(function (x) { return normalizeUsBrowserUrl(x || ''); }).filter(Boolean)
      : [];
    parsed.integrations.usPortalBrowser = {
      enabled: Boolean(rawUs.enabled),
      browserUrl: normalizeUsBrowserUrl(rawUs.browserUrl || ''),
      regionLabel: String(rawUs.regionLabel || 'US-West (California)').trim() || 'US-West (California)',
      provider: String(rawUs.provider || 'Kasm Workspaces Free (US Chrome)').trim() || 'Kasm Workspaces Free (US Chrome)',
      seatUrls: cleanSeatUrls,
      seatPool: cleanSeatPool,
      updatedAt: String(rawUs.updatedAt || '')
    };
    var rawAt = (parsed.integrations.fiAirtable && typeof parsed.integrations.fiAirtable === 'object')
      ? parsed.integrations.fiAirtable
      : {};
    parsed.integrations.fiAirtable = {
      embedUrl: String(rawAt.embedUrl || '').trim(),
      customCities: Array.isArray(rawAt.customCities) ? rawAt.customCities.filter(Boolean) : [],
      customContractors: Array.isArray(rawAt.customContractors) ? rawAt.customContractors.filter(Boolean) : [],
      updatedAt: String(rawAt.updatedAt || '')
    };
    var rawRcEmb = (parsed.integrations.ringCentral && typeof parsed.integrations.ringCentral === 'object')
      ? parsed.integrations.ringCentral
      : {};
    parsed.integrations.ringCentral = {
      enabled: rawRcEmb.enabled !== false,
      autoActivateOnOpsHub: rawRcEmb.autoActivateOnOpsHub !== false,
      clientId: String(rawRcEmb.clientId || '').trim(),
      updatedAt: String(rawRcEmb.updatedAt || '')
    };
    if (!parsed.rcTelemetry || typeof parsed.rcTelemetry !== 'object' || Array.isArray(parsed.rcTelemetry)) {
      parsed.rcTelemetry = {};
    }
    parsed.customClients = (parsed.customClients || []).filter(function (c) {
      return c && c.name !== 'Wisconsin Vision Associates, Inc.' && c.name !== 'Solari';
    });
    parsed.customWorkflows = (parsed.customWorkflows || []).filter(function (w) {
      return w && w.client !== 'Wisconsin Vision Associates, Inc.' && w.client !== 'Solari' &&
        String(w.id || '').indexOf('wva-') !== 0 && String(w.id || '').indexOf('solari-') !== 0;
    });
    var savedThemePref = null;
    try {
      var tpRaw = global.localStorage && global.localStorage.getItem('solari_theme_pref_v1');
      if (tpRaw === 'dark' || tpRaw === 'light') savedThemePref = tpRaw;
    } catch (e) {}
    if (savedThemePref) parsed.theme = savedThemePref;
    else if (!parsed.theme) parsed.theme = 'light';
    if (typeof parsed.sidebarCollapsed !== 'boolean') parsed.sidebarCollapsed = false;
    if (!parsed.usdToPhpRate) parsed.usdToPhpRate = 58.50;
    (parsed.shifts || []).forEach(function (sh) {
      if (!sh.approvalStatus) sh.approvalStatus = sh.clockOutMs ? 'Approved' : 'Pending';
      if (!sh.loginStatus) sh.loginStatus = 'Work';
      if (!Array.isArray(sh.statusEvents)) sh.statusEvents = [];
      (sh.segments || []).forEach(function (seg) {
        if (String(seg.projectId || '').indexOf('solari-mgmt-') === 0) {
          seg.billable = false;
          seg.rate = 0;
        }
      });
    });
    (parsed.employees || []).forEach(function (emp, idx) {
      if (!Array.isArray(emp.roles) || !emp.roles.length) emp.roles = ['Agent'];
      var empMailNorm = String(emp.email || '').trim().toLowerCase();
      var empNameNorm = String(emp.name || '').trim().toLowerCase();
      if (empMailNorm === 'daryl@solaristaffing.com' || emp.id === 'emp-daryl' || empNameNorm === 'daryl llorca') {
        emp.role = 'CEO';
        if (emp.roles.indexOf('CEO') === -1) emp.roles.unshift('CEO');
        if (emp.roles.indexOf('Admin') === -1) emp.roles.push('Admin');
      } else if (emp.id === 'emp-admin' || empMailNorm === 'jp@solaristaffing.com') {
        emp.roles = emp.roles.filter(function (r) { return r !== 'CEO'; });
        if (emp.roles.indexOf('Executive') === -1) emp.roles.unshift('Executive');
        if (emp.roles.indexOf('Admin') === -1) emp.roles.push('Admin');
        if (emp.role === 'CEO' || emp.role === 'Chief Executive Officer') emp.role = 'Executive';
      }
      if (!emp.status) emp.status = 'Active';
      if (!emp.createdAt) emp.createdAt = nowMs();
      var parts = (emp.name || 'User').split(/\s+/);
      if (!emp.firstName) emp.firstName = parts[0] || emp.name;
      if (!emp.lastName) emp.lastName = parts.slice(1).join(' ') || '-';
      if (!emp.employeeId) emp.employeeId = 'EMP-2026-' + String(idx + 1).padStart(4, '0');
      if (typeof emp.idAutoAssigned !== 'boolean') emp.idAutoAssigned = String(emp.employeeId).indexOf('EMP-') === 0;
      if (!emp.location) emp.location = 'Iloilo';
      if (!emp.country) emp.country = 'Philippines';
      if (!emp.manager) emp.manager = '—';
      if (!emp.assignedClient || emp.assignedClient === 'Wisconsin Vision Associates, Inc.' || emp.assignedClient === 'Solari') {
        emp.assignedClient = 'iPermit';
      }
      if (!Array.isArray(emp.assignedWorkflows)) emp.assignedWorkflows = [];
      emp.assignedWorkflows = emp.assignedWorkflows.filter(function (wfId) {
        var idStr = String(wfId || '');
        if (idStr.indexOf('solari-mgmt-') === 0) return true;
        return idStr.indexOf('wva-') !== 0 && idStr.indexOf('solari-') !== 0;
      });
      if (!emp.assignedWorkflows.length && emp.assignedClient === 'iPermit') {
        emp.assignedWorkflows = ['ipermit-permit-application', 'ipermit-auditing'];
      }
      if (!Array.isArray(emp.requirementAttachments)) emp.requirementAttachments = [];
      emp.vpnClientId = String(emp.vpnClientId || '').trim();
      emp.vpnClientName = String(emp.vpnClientName || '').trim();
      emp.vpnAddress = String(emp.vpnAddress || '').trim();
      emp.vpnEnabled = emp.vpnClientId ? (emp.vpnEnabled !== false) : false;
      emp.vpnUpdatedAt = emp.vpnUpdatedAt || null;
      emp.payType = 'Salary';
      if (typeof emp.monthlyCompensation !== 'number' || emp.monthlyCompensation <= 0) {
        emp.monthlyCompensation = Number(emp.monthlySalary) || 32000;
      } else if (emp.monthlyCompensation < 5000 && emp.usdToPhpRate) {
        emp.monthlyCompensation = Math.round(emp.monthlyCompensation * Number(emp.usdToPhpRate) * 100) / 100;
      }
      if (emp.internetStipendAmount === undefined || emp.internetStipendAmount === null || isNaN(Number(emp.internetStipendAmount))) {
        var linkedCandForEmp = (parsed.candidates || []).find(function (c) {
          return c && (c.linkedEmployeeId === emp.id || (emp.email && c.email && String(c.email).trim().toLowerCase() === String(emp.email).trim().toLowerCase()));
        });
        var linkedCtr = linkedCandForEmp && linkedCandForEmp.contract ? linkedCandForEmp.contract : null;
        emp.internetStipendAmount = (linkedCtr && linkedCtr.includeInternetStipend !== false && Number(linkedCtr.internetStipendAmount || 0) > 0)
          ? Number(linkedCtr.internetStipendAmount)
          : 0;
      } else {
        emp.internetStipendAmount = Math.max(0, Number(emp.internetStipendAmount) || 0);
      }
      if (!emp.hireDate) emp.hireDate = '2024-01-15';
      if (!emp.activeStartDate) emp.activeStartDate = emp.hireDate;
      if (!emp.suspensionStart) emp.suspensionStart = '';
      if (!emp.suspensionEnd) emp.suspensionEnd = '';
      if (!emp.suspensionReason) emp.suspensionReason = '';
      if (!emp.terminationDate) emp.terminationDate = '';
      if (!emp.terminationReason) emp.terminationReason = '';
      if (!emp.workerType) emp.workerType = 'Employee';
      if (!emp.employeeType) emp.employeeType = 'Regular';
      if (!emp.company) emp.company = 'Fair Trade Outsourcing, Inc.';
      if (!emp.approvalCadence) emp.approvalCadence = 'Daily';
      if (!emp.level) emp.level = 'Individual Contributor';
      if (!emp.payType) emp.payType = 'Salary';
      if (!emp.exempt) emp.exempt = 'Non-Exempt';
      if (!Array.isArray(emp.certifications)) emp.certifications = [];
      if (!Array.isArray(emp.allocations)) emp.allocations = [];
    });
    return parsed;
  }

  function load() {
    loadPersistedDirtyShifts();
    try {
      var raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.version >= 3 && parsed.employees && parsed.employees.length) {
          state = normalizeState(parsed);
          return state;
        }
      }
    } catch (e) {
      // Fall back to fresh clean state if storage is unavailable or corrupted
    }
    state = normalizeState(Solari.Data.createCleanState());
    try {
      var tpBoot = global.localStorage && global.localStorage.getItem('solari_theme_pref_v1');
      if (tpBoot === 'dark' || tpBoot === 'light') state.theme = tpBoot;
    } catch (e) {}
    save();
    return state;
  }

  function save() {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      }
    } catch (e) {
      // Ignore quota errors in restricted modes
    }
  }

  function subscribe(fn) {
    listeners.push(fn);
  }

  function onAction(fn) {
    actionListeners.push(fn);
  }

  function emitAction(name, detail) {
    actionListeners.forEach(function (fn) {
      fn({ name: name, detail: detail || '', at: nowMs() });
    });
  }

  function clearPendingCloudDeltas() {
    dirtyShiftIds = {};
    dirtyInvoicingIds = {};
    dirtyFiOutboundIds = {};
    dirtyWorkspaceLogIds = {};
    dirtyCandidateIds = {};
    dirtyRequisitionIds = {};
    pendingDeletedEmployeeIds = [];
    pendingDeletedShiftIds = [];
    pendingDeletedScheduleIds = [];
    pendingDeletedInvoicingIds = [];
    pendingDeletedWorkspaceLogIds = [];
    pendingDeletedFiOutboundIds = [];
    pendingDeletedCandidateIds = [];
    pendingDeletedRequisitionIds = [];
    cloudPushNeedsRetry = false;
    cloudPushRetryCount = 0;
    if (cloudPushRetryTimer) {
      global.clearTimeout(cloudPushRetryTimer);
      cloudPushRetryTimer = null;
    }
    savePersistedDirtyShifts();
  }

  function replaceState(nextState) {
    state = (nextState && Array.isArray(nextState.employees) && nextState.employees.length)
      ? normalizeState(nextState)
      : nextState;
    clearPendingCloudDeltas();
    emitAction('replaceState', 'Replaced full workspace state');
    notifyListeners();
    return state;
  }

  function notifyListeners() {
    save();
    if (!suppressCloudPush) {
      scheduleCloudPush();
    }
    listeners.forEach(function (fn) {
      fn(state);
    });
  }

  function getState() {
    if (!state) load();
    return state;
  }

  function isLegacyPlaceholderToolList(list) {
    if (!Array.isArray(list) || !list.length) return true;
    return list.every(function (t) {
      var u = String((t && t.url) || '').toLowerCase();
      return !u || u.indexOf('.example.com') !== -1 || u.indexOf('.solari.work') !== -1;
    });
  }

  function getClientTools() {
    var s = getState();
    if (isLegacyPlaceholderToolList(s.clientTools) && Solari.Data && Array.isArray(Solari.Data.DEFAULT_CLIENT_TOOLS)) {
      return JSON.parse(JSON.stringify(Solari.Data.DEFAULT_CLIENT_TOOLS));
    }
    return (s.clientTools || []).filter(Boolean).slice();
  }

  function normalizeToolUrl(rawUrl) {
    var raw = String(rawUrl || '').trim();
    if (!raw) return '';
    if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
    try {
      var u = new URL(raw);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
      return u.toString();
    } catch (e) {
      return '';
    }
  }

  function recordClientToolAudit(s, actionLabel, detailText) {
    var actor = getActiveEmployee();
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: actor ? actor.id : '',
      action: actionLabel,
      detail: detailText,
      actor: actor ? actor.name : 'Manager',
      at: nowMs()
    });
  }

  function addClientTool(payload) {
    var s = getState();
    var p = payload || {};
    var name = String(p.name || '').trim();
    var url = normalizeToolUrl(p.url);
    if (!name) return { ok: false, error: 'Tool name is required.' };
    if (!url) return { ok: false, error: 'A valid http(s) URL is required.' };
    if (isLegacyPlaceholderToolList(s.clientTools) && Solari.Data && Array.isArray(Solari.Data.DEFAULT_CLIENT_TOOLS)) {
      s.clientTools = JSON.parse(JSON.stringify(Solari.Data.DEFAULT_CLIENT_TOOLS));
    }
    var tool = {
      id: uid('ct'),
      name: name,
      client: String(p.client || 'iPermit').trim() || 'iPermit',
      workflowId: String(p.workflowId || '').trim(),
      workflow: String(p.workflow || 'Shared / Internal').trim() || 'Shared / Internal',
      sopStep: String(p.sopStep || '').trim(),
      tag: String(p.tag || 'Portal').trim() || 'Portal',
      url: url,
      desc: String(p.desc || '').trim(),
      requiresUsIp: Boolean(p.requiresUsIp),
      updatedAt: Date.now()
    };
    s.clientTools.push(tool);
    recordClientToolAudit(s, 'Added Client Tool', tool.client + ' · ' + tool.workflow + ' → ' + tool.name);
    emitAction('addClientTool', tool.name);
    notifyListeners();
    return { ok: true, tool: tool };
  }

  function updateClientTool(id, payload) {
    var s = getState();
    if (isLegacyPlaceholderToolList(s.clientTools) && Solari.Data && Array.isArray(Solari.Data.DEFAULT_CLIENT_TOOLS)) {
      s.clientTools = JSON.parse(JSON.stringify(Solari.Data.DEFAULT_CLIENT_TOOLS));
    }
    var idx = (s.clientTools || []).findIndex(function (t) { return t && t.id === id; });
    if (idx === -1) return { ok: false, error: 'Client tool not found.' };
    var existing = s.clientTools[idx];
    var p = payload || {};
    var name = p.name !== undefined ? String(p.name || '').trim() : existing.name;
    var url = p.url !== undefined ? normalizeToolUrl(p.url) : existing.url;
    if (!name) return { ok: false, error: 'Tool name is required.' };
    if (!url) return { ok: false, error: 'A valid http(s) URL is required.' };
    s.clientTools[idx] = Object.assign({}, existing, {
      name: name,
      client: p.client !== undefined ? (String(p.client || 'iPermit').trim() || 'iPermit') : existing.client,
      workflowId: p.workflowId !== undefined ? String(p.workflowId || '').trim() : (existing.workflowId || ''),
      workflow: p.workflow !== undefined ? (String(p.workflow || 'Shared / Internal').trim() || 'Shared / Internal') : existing.workflow,
      sopStep: p.sopStep !== undefined ? String(p.sopStep || '').trim() : (existing.sopStep || ''),
      tag: p.tag !== undefined ? (String(p.tag || 'Portal').trim() || 'Portal') : existing.tag,
      url: url,
      desc: p.desc !== undefined ? String(p.desc || '').trim() : (existing.desc || ''),
      requiresUsIp: p.requiresUsIp !== undefined ? Boolean(p.requiresUsIp) : Boolean(existing.requiresUsIp),
      updatedAt: Date.now()
    });
    recordClientToolAudit(s, 'Updated Client Tool', s.clientTools[idx].client + ' · ' + s.clientTools[idx].workflow + ' → ' + s.clientTools[idx].name);
    emitAction('updateClientTool', s.clientTools[idx].name);
    notifyListeners();
    return { ok: true, tool: s.clientTools[idx] };
  }

  function deleteClientTool(id) {
    var s = getState();
    if (isLegacyPlaceholderToolList(s.clientTools) && Solari.Data && Array.isArray(Solari.Data.DEFAULT_CLIENT_TOOLS)) {
      s.clientTools = JSON.parse(JSON.stringify(Solari.Data.DEFAULT_CLIENT_TOOLS));
    }
    var idx = (s.clientTools || []).findIndex(function (t) { return t && t.id === id; });
    if (idx === -1) return { ok: false, error: 'Client tool not found.' };
    var removed = s.clientTools.splice(idx, 1)[0];
    recordClientToolAudit(s, 'Removed Client Tool', (removed.client || '') + ' · ' + (removed.name || id));
    emitAction('deleteClientTool', removed.name || id);
    markFullSyncDirty();
    notifyListeners();
    return { ok: true, removed: removed };
  }

  function saveCustomSop(payload) {
    if (!isSupervisorOrUp() && !hasPermission('manage_clients')) {
      return { ok: false, error: 'Supervisor+ access required to build or edit SOPs.' };
    }
    var p = payload || {};
    var title = String(p.title || '').trim();
    if (!title) return { ok: false, error: 'SOP title is required.' };
    var clientName = String(p.client || 'iPermit').trim() || 'iPermit';
    var wfId = String(p.workflowId || '').trim();
    var wfName = String(p.workflowName || '').trim();
    var sla = String(p.sla || '').trim();
    var contactsNote = String(p.contactsNote || '').trim();
    var steps = Array.isArray(p.steps)
      ? p.steps.map(function (st) { return String(st || '').trim(); }).filter(Boolean)
      : [];
    if (!steps.length) return { ok: false, error: 'Add at least one SOP step.' };
    var s = getState();
    s.customSops = Array.isArray(s.customSops) ? s.customSops : [];
    var actor = getActiveEmployee();
    var now = nowMs();
    var idx = p.id ? s.customSops.findIndex(function (x) { return x && x.id === p.id; }) : -1;
    var item;
    if (idx >= 0) {
      item = Object.assign({}, s.customSops[idx], {
        title: title,
        client: clientName,
        workflowId: wfId,
        workflowName: wfName,
        sla: sla,
        contactsNote: contactsNote,
        steps: steps,
        updatedBy: (actor && actor.name) || 'Manager',
        updatedAt: now
      });
      s.customSops[idx] = item;
    } else {
      item = {
        id: uid('sop'),
        title: title,
        client: clientName,
        workflowId: wfId,
        workflowName: wfName,
        sla: sla,
        contactsNote: contactsNote,
        steps: steps,
        createdBy: (actor && actor.name) || 'Manager',
        createdAt: now,
        updatedBy: (actor && actor.name) || 'Manager',
        updatedAt: now
      };
      s.customSops.unshift(item);
    }
    markFullSyncDirty();
    emitAction('saveCustomSop', item.title);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, sop: item };
  }

  function deleteCustomSop(sopId) {
    if (!isSupervisorOrUp() && !hasPermission('manage_clients')) {
      return { ok: false, error: 'Supervisor+ access required.' };
    }
    var s = getState();
    var before = (s.customSops || []).length;
    s.customSops = (s.customSops || []).filter(function (x) { return x && x.id !== sopId; });
    if (s.customSops.length === before) return { ok: false, error: 'SOP not found.' };
    markFullSyncDirty();
    emitAction('deleteCustomSop', sopId);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true };
  }

  function saveTrainingResource(payload) {
    if (!isSupervisorOrUp() && !hasPermission('manage_clients')) {
      return { ok: false, error: 'Supervisor+ access required to add training materials.' };
    }
    var p = payload || {};
    var title = String(p.title || '').trim();
    if (!title) return { ok: false, error: 'Resource title is required.' };
    var url = String(p.url || '').trim();
    var atts = Array.isArray(p.attachments) ? p.attachments.filter(Boolean) : [];
    if (!url && !atts.length) {
      return { ok: false, error: 'Provide a training URL or attach at least one file.' };
    }
    var s = getState();
    s.trainingResources = Array.isArray(s.trainingResources) ? s.trainingResources : [];
    var actor = getActiveEmployee();
    var now = nowMs();
    var idx = p.id ? s.trainingResources.findIndex(function (x) { return x && x.id === p.id; }) : -1;
    var rec;
    if (idx >= 0) {
      rec = Object.assign({}, s.trainingResources[idx], {
        title: title,
        client: String(p.client || 'iPermit').trim() || 'iPermit',
        workflowId: String(p.workflowId || '').trim(),
        workflowName: String(p.workflowName || '').trim(),
        kind: String(p.kind || 'Guide').trim() || 'Guide',
        url: url,
        description: String(p.description || '').trim(),
        attachments: atts,
        updatedBy: (actor && actor.name) || 'Manager',
        updatedAt: now
      });
      s.trainingResources[idx] = rec;
    } else {
      rec = {
        id: uid('res'),
        title: title,
        client: String(p.client || 'iPermit').trim() || 'iPermit',
        workflowId: String(p.workflowId || '').trim(),
        workflowName: String(p.workflowName || '').trim(),
        kind: String(p.kind || 'Guide').trim() || 'Guide',
        url: url,
        description: String(p.description || '').trim(),
        attachments: atts,
        createdBy: (actor && actor.name) || 'Manager',
        createdAt: now,
        updatedBy: (actor && actor.name) || 'Manager',
        updatedAt: now
      };
      s.trainingResources.unshift(rec);
    }
    markFullSyncDirty();
    emitAction('saveTrainingResource', rec.title);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, resource: rec };
  }

  function deleteTrainingResource(resId) {
    if (!isSupervisorOrUp() && !hasPermission('manage_clients')) {
      return { ok: false, error: 'Supervisor+ access required.' };
    }
    var s = getState();
    var before = (s.trainingResources || []).length;
    s.trainingResources = (s.trainingResources || []).filter(function (x) { return x && x.id !== resId; });
    if (s.trainingResources.length === before) return { ok: false, error: 'Resource not found.' };
    markFullSyncDirty();
    emitAction('deleteTrainingResource', resId);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true };
  }

  function getClients() {
    var s = getState();
    var map = {};
    var order = [];
    (Solari.Data.CLIENTS || []).forEach(function (c) {
      if (!c || !c.name || c.name === 'Wisconsin Vision Associates, Inc.' || c.name === 'Solari') return;
      var k = c.name.toLowerCase();
      map[k] = JSON.parse(JSON.stringify(c));
      order.push(k);
    });
    (s.customClients || []).forEach(function (c) {
      if (!c || !c.name || c.name === 'Wisconsin Vision Associates, Inc.' || c.name === 'Solari') return;
      var k = c.name.toLowerCase();
      if (!map[k]) {
        map[k] = JSON.parse(JSON.stringify(c));
        order.push(k);
      } else {
        Object.assign(map[k], c);
      }
    });
    return order.map(function (k) { return map[k]; });
  }

  function getDefaultClientName() {
    var list = getClients();
    return (list[0] && list[0].name) || 'iPermit';
  }

  function addClient(payload) {
    var s = getState();
    var cleanName = String((payload && payload.name) || '').trim();
    if (!cleanName || cleanName === 'Wisconsin Vision Associates, Inc.' || cleanName === 'Solari') return null;
    s.customClients = s.customClients || [];
    var existing = getClients().find(function (c) { return c.name.toLowerCase() === cleanName.toLowerCase(); });
    if (existing) {
      return updateClient(existing.name, payload);
    }
    var wfName = String((payload && (payload.workflowName || payload.subtitle)) || 'Dedicated Client Operations').trim();
    var client = {
      id: uid('client'),
      name: cleanName,
      subtitle: wfName,
      status: String((payload && payload.status) || 'Active').trim(),
      defaultBillable: payload && typeof payload.defaultBillable === 'boolean' ? payload.defaultBillable : true,
      defaultRate: Number((payload && payload.defaultRate) || 0),
      billingContact: String((payload && payload.billingContact) || '').trim(),
      accountOwner: String((payload && payload.accountOwner) || '').trim(),
      renewalDate: String((payload && payload.renewalDate) || '').trim(),
      slaTarget: String((payload && payload.slaTarget) || '>= 95% CSAT').trim(),
      health: String((payload && payload.health) || 'Healthy').trim()
    };
    s.customClients.push(client);
    if (payload && payload.workflowName && String(payload.workflowName).trim()) {
      addCustomWorkflow(client.name, String(payload.workflowName).trim(), {
        billable: client.defaultBillable,
        rate: client.defaultRate,
        contractedFtes: Number(payload.contractedFtes) || 0
      });
    }
    emitAction('addClient', client.name);
    notifyListeners();
    return client;
  }

  function updateClient(clientName, patch) {
    var s = getState();
    s.customClients = s.customClients || [];
    var clean = String(clientName || '').trim().toLowerCase();
    var idx = s.customClients.findIndex(function (c) { return c.name.toLowerCase() === clean; });
    var base = getClients().find(function (c) { return c.name.toLowerCase() === clean; });
    if (!base) return null;
    var updated = Object.assign({}, base, patch || {});
    if (idx >= 0) {
      s.customClients[idx] = updated;
    } else {
      s.customClients.push(updated);
    }
    emitAction('updateClient', updated.name);
    notifyListeners();
    return updated;
  }

  function getAllProjects() {
    var s = getState();
    var deletedIds = Array.isArray(s.deletedWorkflowIds) ? s.deletedWorkflowIds : [];
    var overrides = (s.workflowOverrides && typeof s.workflowOverrides === 'object') ? s.workflowOverrides : {};
    return Solari.Data.PROJECTS.concat(s.customWorkflows || [])
      .filter(function (p) { return p && deletedIds.indexOf(p.id) === -1; })
      .map(function (p) {
        var ov = overrides[p.id];
        return ov ? Object.assign({}, p, ov) : p;
      });
  }

  function getProjectById(projectId) {
    var list = getAllProjects();
    var mgmt = Solari.Data.SOLARI_MANAGEMENT_WORKFLOWS || [];
    return list.find(function (p) { return p.id === projectId; }) ||
      mgmt.find(function (p) { return p.id === projectId; }) ||
      list[0];
  }

  function getSolariManagementWorkflows() {
    return (Solari.Data.SOLARI_MANAGEMENT_WORKFLOWS || []).slice();
  }

  function isSolariManagementWorkflow(projOrId) {
    if (!projOrId) return false;
    if (typeof projOrId === 'string') {
      if (projOrId.indexOf('solari-mgmt-') === 0) return true;
      var found = getProjectById(projOrId);
      return Boolean(found && found.client === 'Solari Management');
    }
    return String(projOrId.id || '').indexOf('solari-mgmt-') === 0 || projOrId.client === 'Solari Management';
  }

  function getEffectiveWorkflowRate(projectId, fallbackRate) {
    var proj = getProjectById(projectId);
    if (!proj) return Number(fallbackRate || 0);
    if (isSolariManagementWorkflow(proj) || proj.defaultBillable === false) return 0;
    if (proj.rate !== undefined && proj.rate !== null && !isNaN(Number(proj.rate))) {
      return Number(proj.rate);
    }
    return Number(fallbackRate || 0);
  }

  function updateWorkflow(wfId, patch) {
    var s = getState();
    if (!wfId || !patch) return null;
    s.customWorkflows = s.customWorkflows || [];
    s.workflowOverrides = s.workflowOverrides || {};
    var isMgmt = isSolariManagementWorkflow(wfId);
    var cleanName = patch.name !== undefined ? String(patch.name || '').trim() : undefined;
    var nextBillable = isMgmt ? false : (patch.defaultBillable !== undefined ? Boolean(patch.defaultBillable) : undefined);
    var nextRate = isMgmt ? 0 : (patch.rate !== undefined ? Math.max(0, Number(patch.rate) || 0) : undefined);
    var nextFtes = patch.contractedFtes !== undefined ? Math.max(0, Number(patch.contractedFtes) || 0) : undefined;

    var customWf = s.customWorkflows.find(function (w) { return w.id === wfId; });
    if (customWf) {
      if (cleanName) customWf.name = cleanName;
      if (nextBillable !== undefined) customWf.defaultBillable = nextBillable;
      if (nextRate !== undefined) customWf.rate = nextRate;
      if (nextFtes !== undefined) customWf.contractedFtes = nextFtes;
    } else {
      var prevOv = s.workflowOverrides[wfId] || {};
      var nextOv = Object.assign({}, prevOv);
      if (cleanName) nextOv.name = cleanName;
      if (nextBillable !== undefined) nextOv.defaultBillable = nextBillable;
      if (nextRate !== undefined) nextOv.rate = nextRate;
      if (nextFtes !== undefined) nextOv.contractedFtes = nextFtes;
      s.workflowOverrides[wfId] = nextOv;
    }
    var updated = getProjectById(wfId);
    emitAction('updateWorkflow', (updated && updated.name) || wfId);
    notifyListeners();
    return updated;
  }

  function deleteWorkflow(wfId) {
    var s = getState();
    if (!wfId) return false;
    s.customWorkflows = (s.customWorkflows || []).filter(function (w) { return w.id !== wfId; });
    s.deletedWorkflowIds = s.deletedWorkflowIds || [];
    if (s.deletedWorkflowIds.indexOf(wfId) === -1) s.deletedWorkflowIds.push(wfId);
    (s.employees || []).forEach(function (emp) {
      if (Array.isArray(emp.assignedWorkflows)) {
        emp.assignedWorkflows = emp.assignedWorkflows.filter(function (id) { return id !== wfId; });
      }
    });
    emitAction('deleteWorkflow', wfId);
    notifyListeners();
    return true;
  }

  function getWorkflowsForClient(clientName) {
    return getAllProjects().filter(function (p) {
      return p.client === clientName;
    });
  }

  function getAssignedWorkflowsForEmployee(emp) {
    var all = getAllProjects();
    var mgmt = getSolariManagementWorkflows();
    var pool = all.concat(mgmt);
    var target = emp || getActiveEmployee();
    if (!target) return all;

    var assignedIds = Array.isArray(target.assignedWorkflows) ? target.assignedWorkflows : [];
    if (assignedIds.length > 0) {
      var filtered = pool.filter(function (p) { return assignedIds.indexOf(p.id) !== -1; });
      if (filtered.length > 0) return filtered;
    }

    var allocNames = Array.isArray(target.allocations)
      ? target.allocations.map(function (a) { return String(a.workflow || '').toLowerCase(); }).filter(Boolean)
      : [];
    if (allocNames.length > 0) {
      var byAlloc = pool.filter(function (p) {
        return allocNames.indexOf(String(p.name || '').toLowerCase()) !== -1;
      });
      if (byAlloc.length > 0) return byAlloc;
    }

    if (target.assignedClient === 'Solari Staffing' || target.assignedClient === 'Solari Management') {
      return mgmt;
    }

    if (target.assignedClient) {
      var byClient = all.filter(function (p) { return p.client === target.assignedClient; });
      if (byClient.length > 0) return byClient;
    }

    return all.slice(0, 1);
  }

  function addCustomWorkflow(clientName, workflowName, options) {
    var s = getState();
    var cleanName = (workflowName || '').trim();
    if (!cleanName) return null;
    s.customWorkflows = s.customWorkflows || [];

    var existing = getWorkflowsForClient(clientName).find(function (w) {
      return w.name.toLowerCase() === cleanName.toLowerCase();
    });
    if (existing) return existing;

    var clientDef = getClients().find(function (c) { return c.name === clientName; });
    var opts = options || {};
    var wf = {
      id: uid('wf'),
      client: clientName,
      name: cleanName,
      defaultBillable: typeof opts.billable === 'boolean' ? opts.billable : (clientDef ? clientDef.defaultBillable : false),
      rate: Number(opts.rate) || (clientDef ? clientDef.defaultRate : 0),
      contractedFtes: Math.max(0, Number(opts.contractedFtes) || 0),
      isBpoPractice: clientName === 'Solari'
    };
    s.customWorkflows.push(wf);
    emitAction('addWorkflow', clientName + ' -> ' + cleanName);
    notifyListeners();
    return wf;
  }

  function getActiveEmployee() {
    var s = getState();
    return s.employees.find(function (e) { return e.id === s.activeEmployeeId; }) || s.employees[0];
  }

  function getOpenShift(employeeId) {
    var s = getState();
    return s.shifts.find(function (sh) {
      return sh.employeeId === employeeId && !sh.clockOutMs;
    }) || null;
  }

  function setActiveEmployee(employeeId) {
    var s = getState();
    if (!canSwitchAccess() && employeeId !== s.activeEmployeeId) return;
    s.activeEmployeeId = employeeId;
    ensurePreviousDayNotificationForEmployee(employeeId, false);
    notifyListeners();
  }

  function setTimezone(tz) {
    var s = getState();
    s.selectedTimezone = tz;
    notifyListeners();
  }

  function getAuthenticatedEmployee() {
    var s = getState();
    if (authenticatedEmployeeId) {
      var found = (s.employees || []).find(function (e) { return e.id === authenticatedEmployeeId; });
      if (found) return found;
    }
    if (cloudProfile) {
      var mail = String(cloudProfile.email || '').trim().toLowerCase();
      var byCloud = (s.employees || []).find(function (e) {
        return (cloudProfile.clerkUserId && e.clerkUserId === cloudProfile.clerkUserId) ||
          (mail && String(e.email || '').trim().toLowerCase() === mail);
      });
      if (byCloud) return byCloud;
    }
    return getActiveEmployee();
  }

  function getActualRoles() {
    var emp = getActiveEmployee();
    return (emp && Array.isArray(emp.roles) && emp.roles.length) ? emp.roles : ['Agent'];
  }

  function canSwitchAccess() {
    if (global.SOLARI_REQUIRE_AUTH !== true) return true;
    var authEmp = getAuthenticatedEmployee();
    var authRoles = (authEmp && Array.isArray(authEmp.roles) && authEmp.roles.length) ? authEmp.roles : getActualRoles();
    return authRoles.indexOf('Admin') !== -1 || authRoles.indexOf('CEO') !== -1;
  }

  function isImpersonating() {
    var s = getState();
    if (s.rolePreview) return true;
    var authEmp = getAuthenticatedEmployee();
    return Boolean(authenticatedEmployeeId && authEmp && s.activeEmployeeId && s.activeEmployeeId !== authenticatedEmployeeId);
  }

  function stopImpersonating() {
    var s = getState();
    s.rolePreview = null;
    if (authenticatedEmployeeId && (s.employees || []).some(function (e) { return e.id === authenticatedEmployeeId; })) {
      s.activeEmployeeId = authenticatedEmployeeId;
    }
    var eff = getEffectiveRoles();
    s.workspaceRole = (eff.length === 1 && eff[0] === 'Agent') ? 'employee' : 'manager';
    emitAction('stopImpersonate', getActiveEmployee().name);
    notifyListeners();
    return true;
  }

  function getCeoEmployee(stateOverride) {
    var s = stateOverride || (typeof state !== 'undefined' && state ? state : getState());
    var emps = (s && Array.isArray(s.employees)) ? s.employees : [];
    var daryl = emps.find(function (e) {
      if (!e) return false;
      var mail = String(e.email || '').trim().toLowerCase();
      var nm = String(e.name || '').trim().toLowerCase();
      return mail === 'daryl@solaristaffing.com' || e.id === 'emp-daryl' || nm === 'daryl llorca';
    });
    if (daryl) return daryl;
    var byRole = emps.find(function (e) {
      return e && (String(e.role || '').trim() === 'CEO' || (Array.isArray(e.roles) && e.roles.indexOf('CEO') !== -1)) &&
        e.id !== 'emp-admin' && String(e.email || '').trim().toLowerCase() !== 'jp@solaristaffing.com';
    });
    return byRole || { id: 'emp-daryl', name: 'Daryl Llorca', email: 'daryl@solaristaffing.com', role: 'CEO', roles: ['CEO', 'Admin'], title: 'Chief Executive Officer' };
  }

  function getCeoName(stateOverride) {
    var ceo = getCeoEmployee(stateOverride);
    return (ceo && ceo.name) ? String(ceo.name).trim() : 'Daryl Llorca';
  }

  function normalizeContractCeoFields(ctr, ceoName) {
    if (!ctr || typeof ctr !== 'object') return;
    var officialCeo = String(ceoName || 'Daryl Llorca').trim() || 'Daryl Llorca';
    var rep = String(ctr.companyRep || '').trim();
    var repTitle = String(ctr.companyRepTitle || '').trim();
    if (!rep || rep === 'JP Zapanta' || (repTitle.toLowerCase().indexOf('ceo') !== -1 && rep !== officialCeo)) {
      ctr.companyRep = officialCeo;
      ctr.companyRepTitle = 'Chief Executive Officer';
    } else if (!repTitle || repTitle === 'CEO' || repTitle === 'CEO / Authorized Signatory') {
      ctr.companyRepTitle = 'Chief Executive Officer';
    }
    if (String(ctr.ceoSignedBy || '').trim() === 'JP Zapanta') {
      ctr.ceoSignedBy = officialCeo;
    }
    if (!ctr.ceoTitle || ctr.ceoTitle === 'CEO' || ctr.ceoTitle === 'CEO / Founder') {
      ctr.ceoTitle = 'Chief Executive Officer';
    }
  }

  function normalizeAllContractsCeo(stateOverride) {
    var s = stateOverride || getState();
    if (!s) return;
    var ceoName = getCeoName(s);
    (s.candidates || []).forEach(function (c) {
      if (c && c.contract) normalizeContractCeoFields(c.contract, ceoName);
    });
    (s.contracts || []).forEach(function (ctr) {
      normalizeContractCeoFields(ctr, ceoName);
    });
  }

  function isAdminOrCeo() {
    var roles = getEffectiveRoles();
    return roles.indexOf('Admin') !== -1 || roles.indexOf('CEO') !== -1;
  }

  function isCommandCenterOwner() {
    var roles = getEffectiveRoles();
    return roles.indexOf('Admin') !== -1 || roles.indexOf('Executive') !== -1 || roles.indexOf('CEO') !== -1;
  }

  function getEffectiveRoles() {
    var s = getState();
    if (s.rolePreview && canSwitchAccess()) return [s.rolePreview];
    return getActualRoles();
  }

  function getPrimaryEffectiveRole() {
    var roles = getEffectiveRoles();
    return roles[0] || 'Agent';
  }

  function getRolePermissions(roleId) {
    var s = getState();
    var ov = (s.rolePermissionOverrides && typeof s.rolePermissionOverrides === 'object') ? s.rolePermissionOverrides : {};
    if (Array.isArray(ov[roleId])) return ov[roleId].slice();
    var def = (Solari.Data.ACCESS_ROLES || []).find(function (r) { return r.id === roleId; });
    return def && Array.isArray(def.permissions) ? def.permissions.slice() : [];
  }

  function hasPermission(perm) {
    var roles = getEffectiveRoles();
    return roles.some(function (roleId) {
      return getRolePermissions(roleId).indexOf(perm) !== -1;
    });
  }

  function canEditRolesAndPermissions() {
    return hasPermission('manage_all_roles') || hasPermission('manage_business_roles');
  }

  function toggleRolePermission(roleId, perm) {
    var s = getState();
    if (!canEditRolesAndPermissions()) {
      return { ok: false, error: 'Only HR, Admin, and up can edit Roles & Permissions.' };
    }
    var isFullAdmin = hasPermission('manage_all_roles');
    if (!isFullAdmin && (roleId === 'Admin' || roleId === 'CEO')) {
      return { ok: false, error: 'Only Admin can modify Admin or CEO role permissions.' };
    }
    s.rolePermissionOverrides = s.rolePermissionOverrides || {};
    var current = getRolePermissions(roleId);
    var idx = current.indexOf(perm);
    if (idx !== -1) {
      current.splice(idx, 1);
    } else {
      current.push(perm);
    }
    s.rolePermissionOverrides[roleId] = current;
    emitAction('toggleRolePermission', roleId + ' (' + perm + ')');
    notifyListeners();
    return { ok: true, permissions: current };
  }

  function isManagerialView() {
    return hasPermission('view_team_timesheets') || hasPermission('view_pto_team') || hasPermission('view_access_management');
  }

  function isManagerOrUp() {
    var roles = getEffectiveRoles();
    return roles.some(function (r) {
      return r === 'Manager' || r === 'Director' || r === 'Executive' || r === 'Admin' || r === 'CEO';
    });
  }

  function isDirectorOrUp() {
    var roles = getEffectiveRoles();
    return roles.some(function (r) {
      return r === 'Director' || r === 'Executive' || r === 'Admin' || r === 'CEO';
    });
  }

  function isAdminOrUp() {
    var roles = getEffectiveRoles();
    return roles.some(function (r) {
      return r === 'Admin' || r === 'CEO';
    });
  }

  function isSupervisorOrUp() {
    var roles = getEffectiveRoles();
    return roles.some(function (r) {
      return r === 'Supervisor' || r === 'Manager' || r === 'Director' || r === 'Executive' || r === 'HR' || r === 'Admin' || r === 'CEO';
    });
  }

  function isQaOrSupervisorOrUp(targetEmp) {
    var allowed = ['QA', 'Supervisor', 'Manager', 'Director', 'Executive', 'HR', 'Admin', 'CEO'];
    var roles = targetEmp
      ? (Array.isArray(targetEmp.roles) ? targetEmp.roles : (targetEmp.role ? [targetEmp.role] : []))
      : getEffectiveRoles();
    if (roles.some(function (r) {
      var low = String(r || '').trim().toLowerCase();
      return allowed.some(function (a) { return a.toLowerCase() === low; });
    })) {
      return true;
    }
    var emp = targetEmp || getActiveEmployee();
    if (!emp) return false;
    var dept = String(emp.department || '').trim().toLowerCase();
    if (dept === 'quality' || dept === 'qa') return true;
    var title = String(emp.role || '').trim();
    return /\b(qa|quality\s*assurance|supervisor|manager|director|executive|admin|ceo)\b/i.test(title);
  }

  function isHomeTeamExempt() {
    return isManagerOrUp();
  }

  function getVisibleEmployeesForHome(targetEmp) {
    var s = getState();
    var active = targetEmp || getActiveEmployee();
    if (isHomeTeamExempt()) return (s.employees || []).slice();
    var myName = String((active && active.name) || '').trim().toLowerCase();
    var myId = active ? active.id : '';
    return (s.employees || []).filter(function (e) {
      if (!e) return false;
      if (e.id === myId) return true;
      var mgr = String(e.manager || '').trim().toLowerCase();
      return Boolean((myName && mgr === myName) || (myId && e.managerId === myId));
    });
  }

  function setRolePreview(roleId) {
    var s = getState();
    if (!canSwitchAccess()) {
      s.rolePreview = null;
      notifyListeners();
      return false;
    }
    s.rolePreview = roleId || null;
    var eff = getEffectiveRoles();
    s.workspaceRole = (eff.length === 1 && eff[0] === 'Agent') ? 'employee' : 'manager';
    emitAction('roleSwitch', roleId || 'Employee Default (' + eff.join(', ') + ')');
    notifyListeners();
    return true;
  }

  function setWorkspaceRole(role) {
    var s = getState();
    s.workspaceRole = role;
    s.rolePreview = role === 'manager' ? 'Manager' : null;
    notifyListeners();
  }

  function clockIn(employeeId, options) {
    var s = getState();
    if (getOpenShift(employeeId)) return null;

    var now = nowMs();
    var opts = options || {};
    var project = getProjectById(opts.projectId);
    var isMgmt = isSolariManagementWorkflow(project);
    var billable = isMgmt ? false : (typeof opts.billable === 'boolean' ? opts.billable : project.defaultBillable);
    var rate = (billable && !isMgmt) ? (Number(opts.rate) || project.rate || getActiveEmployee().hourlyRate || 0) : 0;

    var loginStatus = opts.loginStatus || 'Work';
    var shift = {
      id: uid('sh'),
      employeeId: employeeId,
      clockInMs: now,
      clockOutMs: null,
      lastActivityMs: now,
      updatedAt: now,
      loginStatus: loginStatus,
      breaks: [],
      segments: [
        {
          id: uid('seg'),
          projectId: project.id,
          billable: billable,
          rate: rate,
          startMs: now,
          endMs: null,
          loginStatus: loginStatus,
          note: (opts.note || '').trim()
        }
      ]
    };

    var actorEmp = getActiveEmployee();
    var targetEmpObj = (s.employees || []).find(function (e) { return e && e.id === employeeId; });
    var actorLabel = (actorEmp && actorEmp.name) || (targetEmpObj && targetEmpObj.name) || 'User';
    appendShiftStatusEvent(shift, 'clock_in', 'Clock In (' + loginStatus + ')', project.client + ' · ' + project.name + (billable ? ' (Billable)' : ' (Non-Billable)') + (shift.segments[0].note ? ' — ' + shift.segments[0].note : ''), actorLabel);
    recordTimeclockAttempt(employeeId, 'Clock In (' + loginStatus + ')', project.client + ' · ' + project.name, shift.id);
    s.shifts.unshift(shift);
    markShiftDirty(shift);
    emitAction('clockIn', employeeId + ' (' + project.client + ' · ' + project.name + ' · ' + loginStatus + ')');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return shift;
  }

  function switchSegment(employeeId, options) {
    var shift = getOpenShift(employeeId);
    if (!shift) {
      logFailedTimeclockAction(employeeId, 'Workflow switch failed (no active clock-in)', (options && options.projectId) || '');
      return null;
    }

    var now = nowMs();
    var opts = options || {};
    var project = getProjectById(opts.projectId);
    var isMgmt = isSolariManagementWorkflow(project);
    var billable = isMgmt ? false : (typeof opts.billable === 'boolean' ? opts.billable : project.defaultBillable);
    var rate = (billable && !isMgmt) ? (Number(opts.rate) || project.rate || 0) : 0;
    if (opts.loginStatus) shift.loginStatus = opts.loginStatus;
    shift.lastActivityMs = now;

    (shift.segments || []).forEach(function (seg) {
      if (!seg.endMs) seg.endMs = now;
    });

    var nextSeg = {
      id: uid('seg'),
      projectId: project.id,
      billable: billable,
      rate: rate,
      startMs: now,
      endMs: null,
      loginStatus: shift.loginStatus || 'Work',
      note: (opts.note || '').trim()
    };
    shift.segments.push(nextSeg);
    var swActor = getActiveEmployee();
    appendShiftStatusEvent(shift, 'workflow_switch', 'Switched Workflow', project.client + ' · ' + project.name + (billable ? ' (Billable)' : ' (Non-Billable)') + (nextSeg.note ? ' — ' + nextSeg.note : ''), swActor ? swActor.name : '');
    recordTimeclockAttempt(employeeId, 'Workflow Switch', project.client + ' · ' + project.name, shift.id);
    markShiftDirty(shift);
    emitAction('switchSegment', employeeId + ' -> ' + project.client + ' · ' + project.name + ' (' + (shift.loginStatus || 'Work') + ')');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return nextSeg;
  }

  function setShiftAuxState(employeeId, mode, source) {
    var shift = getOpenShift(employeeId);
    if (!shift) {
      logFailedTimeclockAction(employeeId, 'Status / break change failed (no active clock-in)', 'mode=' + String(mode || '') + ' via ' + String(source || 'ui'));
      return null;
    }
    var now = nowMs();
    shift.lastActivityMs = now;
    (shift.breaks || []).forEach(function (b) {
      if (!b.endMs) {
        b.endMs = now;
        var actEnd = getActiveEmployee();
        appendShiftStatusEvent(shift, 'break_end', 'Break Ended', b.name, actEnd ? actEnd.name : '');
      }
    });
    var loginModes = ['Work', 'Training', 'Coaching', 'Huddle'];
    var normalized = mode === 'active' || mode === 'work' ? 'Work' : (loginModes.find(function (m) {
      return m.toLowerCase() === String(mode || '').toLowerCase();
    }) || '');
    var actAux = getActiveEmployee();
    if (normalized) {
      var prevSt = shift.loginStatus || 'Work';
      lastLocalStatusActionMs = Date.now();
      shift.loginStatus = normalized;
      shift.lastStatusChangeSource = String(source || 'aux-state');
      appendShiftStatusEvent(shift, 'status_change', 'Status: ' + normalized, prevSt + ' → ' + normalized + ' (' + String(source || 'aux-state') + ')', actAux ? actAux.name : '');
      recordTimeclockAttempt(employeeId, 'Live Status -> ' + normalized, prevSt + ' → ' + normalized, shift.id);
      markShiftDirty(shift);
      emitAction('shiftState', employeeId + ' -> ' + normalized);
      notifyListeners();
      if (isCloudSyncEnabled()) pushStateToCloud();
      return { isLoginStatus: true, name: normalized, isCoaching: normalized === 'Coaching' };
    }
    var legacyBreakMap = {
      'short-15': 'break-10',
      'lunch-30': 'lunch-60',
      'meal-60': 'lunch-60',
      'bio-10': 'bio-5'
    };
    var resolvedBreakId = legacyBreakMap[mode] || mode;
    if (resolvedBreakId === 'lunch-60' && String(shift.loginStatus || '').toLowerCase() === 'training') {
      var onFiSeg = (shift.segments || []).some(function (sg) {
        return sg && (sg.projectId === 'ipermit-final-inspection' || String(sg.projectId || '').indexOf('final-inspection') !== -1);
      });
      if (onFiSeg) resolvedBreakId = 'lunch-60-paid';
    }
    var def = Solari.Data.BREAK_TYPES.find(function (b) { return b.id === resolvedBreakId; }) || Solari.Data.BREAK_TYPES[0];
    var brk = {
      id: uid('brk'),
      typeId: def.id,
      name: def.name,
      paid: def.paid,
      isCoaching: !!def.isCoaching,
      expectedMinutes: def.expectedMinutes,
      startMs: now,
      endMs: null
    };
    shift.breaks.push(brk);
    lastLocalStatusActionMs = Date.now();
    shift.lastStatusChangeSource = String(source || 'aux-state');
    appendShiftStatusEvent(shift, 'break_start', 'Break Started', def.name + ' (' + (def.paid ? 'Paid' : 'Unpaid') + ' · via ' + String(source || 'aux-state') + ')', actAux ? actAux.name : '');
    recordTimeclockAttempt(employeeId, 'Break Started -> ' + def.name, def.name + ' (' + String(source || 'aux-state') + ')', shift.id);
    markShiftDirty(shift);
    emitAction('shiftState', employeeId + ' -> ' + def.name);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return brk;
  }

  function startBreak(employeeId, breakTypeId, source) {
    return setShiftAuxState(employeeId, breakTypeId, source || 'break-button');
  }

  function endBreak(employeeId) {
    var shift = getOpenShift(employeeId);
    if (!shift) {
      logFailedTimeclockAction(employeeId, 'End break failed (no active shift)', '');
      return null;
    }
    var activeBreak = (shift.breaks || []).find(function (b) { return !b.endMs; });
    if (!activeBreak) {
      logFailedTimeclockAction(employeeId, 'End break failed (no active break open)', shift.id);
      return null;
    }
    activeBreak.endMs = nowMs();
    lastLocalStatusActionMs = Date.now();
    shift.lastStatusChangeSource = 'end-break-btn';
    var actEndBrk = getActiveEmployee();
    appendShiftStatusEvent(shift, 'break_end', 'Break Ended', activeBreak.name + ' (Resumed ' + (shift.loginStatus || 'Work') + ')', actEndBrk ? actEndBrk.name : '');
    recordTimeclockAttempt(employeeId, 'End Break -> ' + (shift.loginStatus || 'Work'), activeBreak.name, shift.id);
    markShiftDirty(shift);
    emitAction('endBreak', employeeId + ' · ' + activeBreak.name);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return activeBreak;
  }

  function clockOut(employeeId) {
    var shift = getOpenShift(employeeId);
    if (!shift) {
      logFailedTimeclockAction(employeeId, 'Clock Out failed (no active clock-in)', '');
      return null;
    }

    var now = nowMs();
    var actOut = getActiveEmployee();
    (shift.breaks || []).forEach(function (b) {
      if (!b.endMs) {
        b.endMs = now;
        appendShiftStatusEvent(shift, 'break_end', 'Break Auto-Closed on Clock Out', b.name, actOut ? actOut.name : '');
      }
    });
    (shift.segments || []).forEach(function (seg) {
      if (!seg.endMs) seg.endMs = now;
    });
    shift.clockOutMs = now;
    userInitiatedClockOutMap[shift.id] = Date.now();
    lastLocalStatusActionMs = Date.now();
    appendShiftStatusEvent(shift, 'clock_out', 'Clock Out', 'Shift completed', actOut ? actOut.name : '');
    recordTimeclockAttempt(employeeId, 'Clock Out', 'Shift completed', shift.id);
    markShiftDirty(shift);
    emitAction('clockOut', employeeId);
    notifyListeners();
    var pushPromOut = isCloudSyncEnabled() ? pushStateToCloud() : Promise.resolve();
    lastClockOutSyncPromise = pushPromOut;
    // Server-side POST /api/timeclock/sync is the single authoritative EOD clock-out dispatcher
    // (with atomic KV dedup lock) so client does not fire a duplicate sendEodReportEmail call.
    return shift;
  }

  function setEmployeeLiveStatus(employeeId, mode) {
    if (!isSupervisorOrUp()) {
      return { ok: false, error: 'Supervisor and up access required to change live status.' };
    }
    var s = getState();
    var emp = (s.employees || []).find(function (e) { return e.id === employeeId; });
    if (!emp) return { ok: false, error: 'Employee not found.' };
    var cleanMode = String(mode || '').trim();
    if (!cleanMode || cleanMode === 'ClockOut' || cleanMode === 'Off Shift') {
      var closed = clockOut(employeeId);
      return { ok: true, status: 'Off Shift', shift: closed };
    }
    var open = getOpenShift(employeeId);
    if (!open) {
      var assigned = getAssignedWorkflowsForEmployee(emp);
      var proj = (assigned && assigned[0]) || getAllProjects()[0];
      var isAuxLogin = ['Work', 'Training', 'Coaching', 'Huddle'].indexOf(cleanMode) !== -1;
      open = clockIn(employeeId, {
        projectId: proj ? proj.id : '',
        loginStatus: isAuxLogin ? cleanMode : 'Work',
        note: 'Live status set by ' + getActiveEmployee().name
      });
      if (open) {
        open.lastStatusChangeSource = 'live-dropdown';
      }
      if (!isAuxLogin && open) {
        setShiftAuxState(employeeId, cleanMode, 'live-dropdown');
      }
      return { ok: true, status: cleanMode, shift: open };
    }
    var res = setShiftAuxState(employeeId, cleanMode, 'live-dropdown');
    return { ok: true, status: cleanMode, detail: res, shift: open };
  }

  function addManualShift(employeeId, payload) {
    var s = getState();
    var startMs = payload.clockInMs;
    var endMs = payload.clockOutMs;
    if (!startMs || !endMs || endMs <= startMs) return null;

    var breaks = [];
    if (payload.unpaidBreakMinutes > 0) {
      var bStart = startMs + Math.floor((endMs - startMs) / 2);
      var bEnd = Math.min(endMs, bStart + payload.unpaidBreakMinutes * 60000);
      breaks.push({
        id: uid('brk'),
        typeId: 'lunch-60',
        name: 'Unpaid Break (Manual)',
        paid: false,
        startMs: bStart,
        endMs: bEnd
      });
    }

    var project = getProjectById(payload.projectId);
    var isMgmt = isSolariManagementWorkflow(project);
    var billable = isMgmt ? false : !!payload.billable;
    var shift = {
      id: uid('sh'),
      employeeId: employeeId,
      approvalStatus: 'Pending',
      timezone: payload.timezone || s.selectedTimezone,
      clockInMs: startMs,
      clockOutMs: endMs,
      breaks: breaks,
      segments: [
        {
          id: uid('seg'),
          projectId: project.id,
          billable: billable,
          rate: billable ? (Number(payload.rate) || project.rate || 0) : 0,
          startMs: startMs,
          endMs: endMs,
          note: (payload.note || '').trim()
        }
      ]
    };

    s.shifts.unshift(shift);
    markShiftDirty(shift);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return shift;
  }

  function toggleShiftBillable(shiftId) {
    var s = getState();
    var shift = s.shifts.find(function (sh) { return sh.id === shiftId; });
    if (!shift) return;
    var emp = s.employees.find(function (e) { return e.id === shift.employeeId; });
    var fallbackRate = emp ? emp.hourlyRate : 90;

    (shift.segments || []).forEach(function (seg) {
      if (isSolariManagementWorkflow(seg.projectId)) {
        seg.billable = false;
        seg.rate = 0;
        return;
      }
      seg.billable = !seg.billable;
      if (seg.billable && !seg.rate) {
        var proj = getProjectById(seg.projectId);
        seg.rate = (proj && proj.rate) || fallbackRate;
      }
    });
    markShiftDirty(shift);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
  }

  function recordShiftActivity(employeeId) {
    var s = getState();
    var targetId = employeeId || (getActiveEmployee() && getActiveEmployee().id);
    if (!targetId) return false;
    var sh = getOpenShift(targetId);
    if (!sh) return false;
    var now = nowMs();
    if (sh.lastActivityMs && now - sh.lastActivityMs < 60000) return false;
    sh.lastActivityMs = now;
    save();
    return true;
  }

  function getScheduledAutoClockOutInfo() {
    return null;
  }

  function getScheduledAutoClockOutMs() {
    return null;
  }

  function enforceIdleClockOuts() {
    return [];
  }

  function updateShift(shiftId, payload, options) {
    var s = getState();
    var opts = options || {};
    if (!opts.approvedCorrection && !isManagerOrUp()) {
      return { ok: false, error: 'Only Managers and up can edit timeclocks directly.' };
    }
    var sh = (s.shifts || []).find(function (item) { return item.id === shiftId; });
    if (!sh) return { ok: false, error: 'Shift record not found.' };
    if (payload.clockInMs) sh.clockInMs = Number(payload.clockInMs);
    if (payload.clockOutMs !== undefined) {
      sh.clockOutMs = payload.clockOutMs ? Number(payload.clockOutMs) : null;
    }
    if (sh.clockOutMs && sh.clockOutMs <= sh.clockInMs) {
      sh.clockOutMs = sh.clockInMs + 60000;
    }
    if (payload.unpaidBreakMinutes !== undefined) {
      var mins = Math.max(0, Math.round(Number(payload.unpaidBreakMinutes) || 0));
      var shiftEndRef = sh.clockOutMs || nowMs();
      var shiftDur = Math.max(0, shiftEndRef - sh.clockInMs);
      var paidBreaks = (sh.breaks || []).filter(function (b) { return b && b.paid; });
      if (mins > 0) {
        var durMs = Math.min(mins * 60000, shiftDur);
        var bStart = sh.clockInMs + Math.floor((shiftDur - durMs) / 2);
        var bEnd = bStart + durMs;
        paidBreaks.push({
          id: 'brk-unpaid-edit-' + sh.id,
          typeId: 'lunch-60',
          name: 'Unpaid Break (Edited)',
          paid: false,
          expectedMinutes: mins,
          startMs: bStart,
          endMs: bEnd
        });
      }
      sh.breaks = paidBreaks;
      sh.manualBreakOverride = true;
      sh.manualBreakUpdatedAt = nowMs();
    }
    if (payload.projectId) {
      var proj = getProjectById(payload.projectId);
      var isMgmt = isSolariManagementWorkflow(proj);
      var segBillable = isMgmt ? false : (payload.billable !== undefined ? !!payload.billable : !!proj.defaultBillable);
      var segRate = (segBillable && !isMgmt) ? (Number(payload.rate) || proj.rate || 0) : 0;
      if (!Array.isArray(sh.segments) || !sh.segments.length) {
        sh.segments = [{
          id: uid('seg'),
          projectId: proj.id,
          billable: segBillable,
          rate: segRate,
          startMs: sh.clockInMs,
          endMs: sh.clockOutMs,
          note: (payload.note || '').trim()
        }];
      } else {
        sh.segments[0].projectId = proj.id;
        sh.segments[0].billable = segBillable;
        sh.segments[0].rate = segRate;
        sh.segments[0].startMs = sh.clockInMs;
        if (sh.segments.length === 1) sh.segments[0].endMs = sh.clockOutMs;
        if (payload.note !== undefined) sh.segments[0].note = String(payload.note || '').trim();
        for (var i = 1; i < sh.segments.length; i++) {
          if (sh.clockOutMs && (!sh.segments[i].endMs || i === sh.segments.length - 1)) {
            sh.segments[i].endMs = sh.clockOutMs;
          }
        }
      }
    } else if (payload.billable !== undefined || payload.note !== undefined) {
      (sh.segments || []).forEach(function (seg, idx) {
        var mgmt = isSolariManagementWorkflow(seg.projectId);
        if (payload.billable !== undefined) {
          seg.billable = mgmt ? false : !!payload.billable;
          if (!seg.billable) seg.rate = 0;
          else if (!seg.rate) seg.rate = getEffectiveWorkflowRate(seg.projectId, 0);
        }
        if (idx === 0 && payload.note !== undefined) seg.note = String(payload.note || '').trim();
        if (idx === 0) seg.startMs = sh.clockInMs;
        if (idx === sh.segments.length - 1 && sh.clockOutMs) seg.endMs = sh.clockOutMs;
      });
    }
    // Always clamp breaks & segments strictly within [clockInMs, clockOutMs] when edited so inverted/overflowing entries cannot occur
    if (sh.clockInMs) {
      var clampEnd = sh.clockOutMs || null;
      if (Array.isArray(sh.breaks)) {
        sh.breaks = sh.breaks.filter(Boolean).map(function (b) {
          var bs = Math.max(sh.clockInMs, Number(b.startMs) || sh.clockInMs);
          var be = b.endMs != null ? Number(b.endMs) : null;
          if (clampEnd) {
            if (bs > clampEnd) bs = clampEnd;
            if (be == null || be > clampEnd) be = clampEnd;
          }
          if (be != null && be < bs) be = bs;
          return Object.assign({}, b, { startMs: bs, endMs: be });
        }).filter(function (b) {
          return !clampEnd || (b.endMs != null && b.endMs > b.startMs);
        });
      }
      if (Array.isArray(sh.segments) && sh.segments.length) {
        var cleanSegs = [];
        for (var si = 0; si < sh.segments.length; si++) {
          var sg = sh.segments[si];
          if (!sg) continue;
          var sStart = si === 0 ? sh.clockInMs : Math.max(sh.clockInMs, Number(sg.startMs) || sh.clockInMs);
          var sEnd = sg.endMs != null ? Number(sg.endMs) : clampEnd;
          if (clampEnd) {
            if (sStart >= clampEnd) continue;
            if (sEnd == null || sEnd > clampEnd) sEnd = clampEnd;
            if (sEnd <= sStart) continue;
          }
          if (cleanSegs.length && cleanSegs[cleanSegs.length - 1].endMs && sStart < cleanSegs[cleanSegs.length - 1].endMs) {
            sStart = cleanSegs[cleanSegs.length - 1].endMs;
            if (clampEnd && sEnd <= sStart) continue;
          }
          cleanSegs.push(Object.assign({}, sg, { startMs: sStart, endMs: sEnd }));
        }
        if (cleanSegs.length) {
          cleanSegs[0].startMs = sh.clockInMs;
          if (clampEnd) cleanSegs[cleanSegs.length - 1].endMs = clampEnd;
          sh.segments = cleanSegs;
        }
      }
    }
    var actor = getActiveEmployee();
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: sh.employeeId,
      action: opts.approvedCorrection ? 'Timecard Correction Applied' : 'Timeclock Edited',
      detail: 'Updated shift ' + shiftId + ' (' + Solari.Time.getDateKeyInZone(sh.clockInMs, s.selectedTimezone) + ')',
      actor: actor ? actor.name : 'Manager',
      at: nowMs()
    });
    markShiftDirty(sh);
    emitAction('updateShift', shiftId);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, shift: sh };
  }

  function deleteShift(shiftId) {
    var s = getState();
    s.shifts = (s.shifts || []).filter(function (sh) { return sh.id !== shiftId; });
    s.deletedShiftIds = s.deletedShiftIds || [];
    if (s.deletedShiftIds.indexOf(shiftId) === -1) {
      s.deletedShiftIds.push(shiftId);
    }
    if (pendingDeletedShiftIds.indexOf(shiftId) === -1) {
      pendingDeletedShiftIds.push(shiftId);
    }
    delete dirtyShiftIds[shiftId];
    savePersistedDirtyShifts();
    delete recentLocalShifts[shiftId];
    localStateMutationSeq++;
    emitAction('deleteShift', shiftId);
    notifyListeners();
    if (isCloudSyncEnabled()) {
      pushStateToCloud();
    }
  }

  function requestPto(payload) {
    var s = getState();
    var emp = (s.employees || []).find(function (e) { return e.id === payload.employeeId; }) || getActiveEmployee();
    var todayDk = Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone);
    var reqHours = Number(payload.hours) || 0;
    if (reqHours <= 0) {
      return { ok: false, error: 'Leave hours must be greater than 0.' };
    }
    if (emp && Solari.Time && typeof Solari.Time.computePtoBalance === 'function') {
      var bal = Solari.Time.computePtoBalance(emp, s.ptoRequests || []);
      var bucket = payload.type === 'sick' ? bal.sick : (payload.type === 'personal' ? bal.personal : bal.vacation);
      var avail = Math.max(0, Math.round(((bucket ? bucket.remaining : 0) - (bucket ? bucket.pending : 0)) * 100) / 100);
      if (!payload.bypassAccrualCheck && reqHours > avail) {
        var typeName = payload.type === 'sick' ? 'Sick Leave (SL)' : (payload.type === 'personal' ? 'Personal Leave' : 'Paid Time Off (PTO)');
        return {
          ok: false,
          error: 'Requested ' + reqHours + 'h exceeds your available accrued ' + typeName + ' balance (' + avail + 'h remaining).'
        };
      }
    }
    if (payload.enforceNotice && payload.startDate) {
      var lp = getLeavePolicyConfig();
      if (payload.type === 'vacation') {
        var noticeDays = Math.max(0, Number(lp.ptoAdvanceNoticeDays !== undefined ? lp.ptoAdvanceNoticeDays : 14) || 0);
        var minAllowedDk = Solari.Time.shiftDateKey(todayDk, noticeDays);
        if (payload.startDate < minAllowedDk) {
          return {
            ok: false,
            error: 'Contractual Policy: Paid Time Off (PTO) must be requested at least ' + noticeDays + ' days in advance (earliest ' + minAllowedDk + ').'
          };
        }
      } else if (payload.type === 'sick') {
        var cutoff = (Solari.Time && typeof Solari.Time.getCutoffPeriod === 'function')
          ? Solari.Time.getCutoffPeriod(nowMs(), s.selectedTimezone)
          : { startKey: todayDk, endKey: todayDk, label: todayDk };
        if (lp.allowSickBackfileInCutoff) {
          if (payload.startDate < cutoff.startKey) {
            return {
              ok: false,
              error: 'Policy: Sick Leave can only be back-filed within the current payroll cut-off (' + cutoff.label + ', starting ' + cutoff.startKey + ').'
            };
          }
        } else if (payload.startDate < todayDk) {
          return {
            ok: false,
            error: 'Policy: Back-filing Sick Leave is disabled. Earliest allowed date is today (' + todayDk + ').'
          };
        }
      }
    }
    var req = {
      id: uid('pto'),
      employeeId: payload.employeeId,
      type: payload.type,
      startDate: payload.startDate,
      endDate: payload.endDate,
      hours: reqHours,
      status: payload.autoApprove ? 'Approved' : 'Pending',
      reason: (payload.reason || '').trim() || 'Time off request',
      createdAt: nowMs()
    };
    s.ptoRequests.unshift(req);
    emitAction('requestPto', payload.employeeId + ' (' + reqHours + 'h ' + payload.type + ')');
    notifyListeners();
    return req;
  }

  function updatePtoStatus(ptoId, status) {
    var s = getState();
    var req = s.ptoRequests.find(function (r) { return r.id === ptoId; });
    if (!req) return;
    req.status = status;
    notifyListeners();
  }

  function generateNextEmployeeId() {
    var s = getState();
    var year = new Date(nowMs()).getFullYear();
    var maxSeq = 0;
    (s.employees || []).forEach(function (e) {
      var m = String(e.employeeId || '').match(/^EMP-\d{4}-(\d+)$/);
      if (m) {
        var n = Number(m[1]);
        if (n > maxSeq) maxSeq = n;
      }
    });
    return 'EMP-' + year + '-' + String(maxSeq + 1).padStart(4, '0');
  }

  function addEmployee(payload) {
    var s = getState();
    var name = (payload.name || ((payload.firstName || '') + ' ' + (payload.lastName || ''))).trim();
    if (!name) return null;
    var parts = name.split(/\s+/);
    var initials = parts.length >= 2
      ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
      : name.slice(0, 2).toUpperCase();

    var firstName = (payload.firstName || parts[0] || name).trim();
    var lastName = (payload.lastName || parts.slice(1).join(' ') || '-').trim();
    var statusVal = payload.status || 'Active';
    var shouldAutoId = (statusVal === 'Hired' || statusVal === 'Active') && !payload.employeeId;
    var empNum = shouldAutoId ? generateNextEmployeeId() : (payload.employeeId || generateNextEmployeeId()).trim();
    var todayDk = Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone);

    var billRate = 0;
    var compHrRate = 0;
    var monthlyComp = payload.monthlyCompensation !== undefined ? Number(payload.monthlyCompensation) : 32000;
    var stipendAmt = (payload.internetStipendAmount !== undefined && payload.internetStipendAmount !== '')
      ? Math.max(0, Number(payload.internetStipendAmount) || 0)
      : 0;
    var resolvedActiveStart = payload.activeStartDate || payload.hireDate || todayDk;
    var hasExplicitCycles = payload.billingCyclesWorked !== undefined && payload.billingCyclesWorked !== '';
    var autoCycles = (Solari.Time && typeof Solari.Time.computeCompletedBillingCycles === 'function')
      ? Solari.Time.computeCompletedBillingCycles(resolvedActiveStart, nowMs(), s.selectedTimezone)
      : 0;
    var cyclesWorked = hasExplicitCycles ? Math.max(0, Number(payload.billingCyclesWorked) || 0) : autoCycles;
    var emp = {
      id: uid('emp'),
      employeeId: empNum,
      idAutoAssigned: shouldAutoId || String(empNum).indexOf('EMP-') === 0,
      firstName: firstName,
      lastName: lastName,
      name: name,
      initials: initials,
      role: (payload.role || 'Support Agent').trim(),
      roleDescription: (payload.roleDescription || 'Operations & client workflow delivery').trim(),
      roles: Array.isArray(payload.roles) && payload.roles.length ? payload.roles.slice() : ['Agent'],
      status: statusVal === 'Hired' ? 'Active' : statusVal,
      createdAt: nowMs(),
      company: (payload.company || 'Fair Trade Outsourcing Philippines').trim(),
      department: (payload.department || 'Delivery').trim(),
      location: (payload.location || 'Iloilo').trim(),
      country: (payload.country || 'Philippines').trim(),
      manager: (payload.manager || '—').trim(),
      assignedClient: (payload.assignedClient || getDefaultClientName()).trim(),
      assignedWorkflows: Array.isArray(payload.assignedWorkflows) ? payload.assignedWorkflows.slice() : [],
      hireDate: payload.hireDate || todayDk,
      trainingStartDate: payload.trainingStartDate || resolvedActiveStart,
      activeStartDate: resolvedActiveStart,
      suspensionStart: payload.suspensionStart || '',
      suspensionEnd: payload.suspensionEnd || '',
      suspensionReason: payload.suspensionReason || '',
      terminationDate: payload.terminationDate || '',
      terminationReason: payload.terminationReason || '',
      regularizationDate: payload.regularizationDate || 'N/A',
      positionStartDate: payload.hireDate || todayDk,
      originalHireDate: payload.hireDate || todayDk,
      seniorityDate: payload.hireDate || todayDk,
      workerType: payload.workerType || 'Employee',
      employeeType: payload.employeeType || 'Regular',
      level: payload.level || 'Individual Contributor',
      payType: 'Salary',
      exempt: payload.exempt || 'Non-Exempt',
      approvalCadence: payload.approvalCadence || 'Daily',
      timezone: payload.timezone || s.selectedTimezone,
      scheduledStart: payload.scheduledStart || '09:00',
      billableRate: billRate,
      hourlyRate: billRate,
      compHourlyRate: compHrRate,
      monthlyCompensation: monthlyComp,
      internetStipendAmount: stipendAmt,
      billingCyclesWorked: cyclesWorked,
      billingCyclesManual: hasExplicitCycles && isManagerOrUp() && cyclesWorked !== autoCycles,
      ptoAllowance: { vacation: 0, sick: 0, personal: 0 },
      notifyChannel: payload.notifyChannel || 'In-App + Email Notification',
      email: (payload.email || '').trim() || (name.toLowerCase().replace(/\s+/g, '.') + '@solaristaffing.net'),
      certifications: Array.isArray(payload.certifications) ? payload.certifications : [],
      requirementAttachments: Array.isArray(payload.requirementAttachments) ? payload.requirementAttachments.slice() : [],
      wiseAccount: String(payload.wiseAccount || '').trim(),
      vpnClientId: String(payload.vpnClientId || '').trim(),
      vpnClientName: String(payload.vpnClientName || '').trim(),
      vpnAddress: String(payload.vpnAddress || '').trim(),
      vpnEnabled: Boolean(payload.vpnClientId && payload.vpnEnabled !== false),
      vpnUpdatedAt: payload.vpnUpdatedAt || null,
      allocations: Array.isArray(payload.allocations) ? payload.allocations : []
    };
    markFullSyncDirty();
    s.employees.push(emp);
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: emp.id,
      action: 'Employee Onboarded',
      detail: 'Provisioned ' + emp.role + ' [' + emp.roles.join(', ') + '] · Email notice queued for ' + emp.email,
      actor: getActiveEmployee().name,
      at: nowMs()
    });
    if (emp.email && emp.roles && emp.roles.length) {
      s.notifications = s.notifications || [];
      s.notifications.unshift({
        id: uid('notif'),
        dedupeKey: 'access-email::' + emp.id + '::' + nowMs(),
        employeeId: emp.id,
        employeeName: emp.name,
        dateKey: todayDk,
        timeZone: emp.timezone,
        title: 'ERP Access Provisioned — Email Notification (' + emp.email + ')',
        message: 'Access granted for ' + emp.name + ' (' + emp.roles.join(', ') + ') on ' + (emp.assignedClient || getDefaultClientName()) + '. Ready for ERP login email dispatch.',
        channel: 'Email Notification',
        read: false,
        dispatchedAt: nowMs()
      });
    }
    if (payload.selectAfterAdd !== false) {
      s.activeEmployeeId = emp.id;
    }
    emitAction('addUser', emp.name + ' [' + emp.roles.join(', ') + ']');
    notifyListeners();
    return emp;
  }

  function countActiveAdmins(employees) {
    return (employees || []).filter(function (e) {
      return e.status !== 'Revoked' && Array.isArray(e.roles) && e.roles.indexOf('Admin') !== -1;
    }).length;
  }

  function toggleUserRole(employeeId, roleId) {
    var s = getState();
    var emp = s.employees.find(function (e) { return e.id === employeeId; });
    if (!emp) return { ok: false, error: 'User not found.' };

    var canAll = hasPermission('manage_all_roles');
    var canBiz = hasPermission('manage_business_roles');
    if (!canAll && !canBiz) {
      return { ok: false, error: 'Your current access level cannot modify roles.' };
    }
    if (!canAll && (roleId === 'Admin' || roleId === 'CEO')) {
      return { ok: false, error: 'Only Admin can grant or revoke Admin / CEO roles.' };
    }

    emp.roles = Array.isArray(emp.roles) ? emp.roles.slice() : ['Agent'];
    var idx = emp.roles.indexOf(roleId);
    if (idx !== -1) {
      if (roleId === 'Admin' && countActiveAdmins(s.employees) <= 1) {
        return { ok: false, error: 'Cannot remove Admin from the last active Admin.' };
      }
      if (emp.roles.length <= 1) {
        return { ok: false, error: 'A user must retain at least one access level.' };
      }
      emp.roles.splice(idx, 1);
    } else {
      emp.roles.push(roleId);
    }

    emitAction('toggleRole', emp.name + ' -> [' + emp.roles.join(', ') + ']');
    notifyListeners();
    return { ok: true, roles: emp.roles };
  }

  function toggleUserStatus(employeeId) {
    var s = getState();
    if (!hasPermission('revoke_users')) {
      return { ok: false, error: 'Your access level cannot revoke or restore users.' };
    }
    var emp = s.employees.find(function (e) { return e.id === employeeId; });
    if (!emp) return { ok: false, error: 'User not found.' };

    var nextStatus = emp.status === 'Revoked' ? 'Active' : 'Revoked';
    if (nextStatus === 'Revoked' && (emp.roles || []).indexOf('Admin') !== -1 && countActiveAdmins(s.employees) <= 1) {
      return { ok: false, error: 'Cannot revoke the last active Admin.' };
    }
    emp.status = nextStatus;
    emitAction('userStatus', emp.name + ' -> ' + nextStatus);
    notifyListeners();
    return { ok: true, status: nextStatus };
  }

  function deleteUser(employeeId, options) {
    var s = getState();
    var opts = options || {};
    var canDelete = hasPermission('delete_users') || (opts.fromLifecycle && hasPermission('edit_employees'));
    if (!canDelete) {
      return { ok: false, error: 'Manager and up or Admin clearance required to delete records.' };
    }
    if (s.employees.length <= 1) {
      return { ok: false, error: 'Cannot delete the only remaining user.' };
    }
    var emp = s.employees.find(function (e) { return e.id === employeeId; });
    if (!emp) return { ok: false, error: 'User not found.' };
    if ((emp.roles || []).indexOf('Admin') !== -1 && emp.status !== 'Revoked' && countActiveAdmins(s.employees) <= 1) {
      return { ok: false, error: 'Cannot delete the last active Admin profile.' };
    }

    s.employees = s.employees.filter(function (e) { return e.id !== employeeId; });
    if (pendingDeletedEmployeeIds.indexOf(employeeId) === -1) {
      pendingDeletedEmployeeIds.push(employeeId);
    }
    s.shifts = s.shifts.filter(function (sh) { return sh.employeeId !== employeeId; });
    s.schedules = (s.schedules || []).filter(function (sc) { return sc.employeeId !== employeeId; });
    s.scheduleSwaps = (s.scheduleSwaps || []).filter(function (sw) { return sw.employeeId !== employeeId; });
    s.ptoRequests = s.ptoRequests.filter(function (r) { return r.employeeId !== employeeId; });
    s.notifications = s.notifications.filter(function (n) { return n.employeeId !== employeeId; });
    if (s.activeEmployeeId === employeeId) {
      s.activeEmployeeId = s.employees[0].id;
    }
    emitAction('deleteUser', emp.name);
    notifyListeners();
    return { ok: true, deletedName: emp.name };
  }

  function buildPrevDayMessage(employee, summary) {
    var netText = Solari.Time.formatDuration(summary.netWorkedMs, false);
    var grossText = Solari.Time.formatDuration(summary.grossMs, false);
    var billText = Solari.Time.formatDuration(summary.billableMs, false);
    var unpaidBreakText = Solari.Time.formatDuration(summary.unpaidBreakMs, false);

    if (summary.shiftCount === 0) {
      return 'No logged shifts recorded on ' + summary.formattedDate + ' (' + summary.timeZone + '). Total worked: 0h 00m.';
    }
    return (
      'Yesterday (' + summary.formattedDate + ' · ' + summary.timeZone + ') you worked ' +
      netText + ' net (' + grossText + ' gross, ' + unpaidBreakText + ' unpaid break, ' +
      billText + ' billable).'
    );
  }

  function ensurePreviousDayNotificationForEmployee(employeeId, forceDuplicate) {
    var s = getState();
    var emp = s.employees.find(function (e) { return e.id === employeeId; });
    if (!emp) return null;

    var tz = s.selectedTimezone || emp.timezone;
    var summary = Solari.Time.getPreviousDaySummary(s, employeeId, tz);
    var dedupeKey = employeeId + '::' + summary.dateKey + '::' + tz;

    if (!forceDuplicate) {
      var existing = s.notifications.find(function (n) { return n.dedupeKey === dedupeKey; });
      if (existing) return existing;
    }

    var notif = {
      id: uid('notif'),
      dedupeKey: dedupeKey,
      employeeId: employeeId,
      employeeName: emp.name,
      dateKey: summary.dateKey,
      timeZone: tz,
      summary: summary,
      title: 'Previous Day Total Hours — ' + Solari.Time.formatDuration(summary.netWorkedMs, false),
      message: buildPrevDayMessage(emp, summary),
      channel: emp.notifyChannel || 'In-App Digest',
      read: false,
      dispatchedAt: nowMs()
    };

    s.notifications.unshift(notif);
    emitAction('prevDayAlert', emp.name + ' (' + summary.dateKey + ')');
    return notif;
  }

  function dispatchAllAgentsPreviousDayNotifications() {
    var s = getState();
    var created = [];
    s.employees.forEach(function (emp) {
      var n = ensurePreviousDayNotificationForEmployee(emp.id, true);
      if (n) created.push(n);
    });
    notifyListeners();
    return created;
  }

  function markNotificationRead(notifId) {
    var s = getState();
    var n = s.notifications.find(function (item) { return item.id === notifId; });
    if (n) {
      n.read = true;
      notifyListeners();
    }
  }

  function isSentinelBotNotifRecord(n) {
    if (!n) return false;
    var ch = String(n.channel || '');
    var dk = String(n.dedupeKey || '');
    var tp = String(n.sentinelType || n.type || '');
    return ch === 'Sentinel Bot Alert' ||
      ch === 'Solari Sentinel Bot' ||
      dk.indexOf('sentinel::') === 0 ||
      tp.indexOf('sentinel') !== -1 ||
      tp.indexOf('command_center') !== -1 ||
      tp.indexOf('failed_status') !== -1;
  }

  function markAllNotificationsRead(employeeId) {
    var s = getState();
    s.notifications.forEach(function (n) {
      if (!employeeId || n.employeeId === employeeId) {
        n.read = true;
      }
    });
    notifyListeners();
  }

  function markAllSentinelAlertsRead() {
    var s = getState();
    var changed = 0;
    (s.notifications || []).forEach(function (n) {
      if (isSentinelBotNotifRecord(n) && !n.read) {
        n.read = true;
        changed++;
      }
    });
    if (changed > 0) {
      save();
      notifyListeners();
      if (isCloudSyncEnabled()) pushStateToCloud();
    }
    return { ok: true, count: changed };
  }

  function clearReadSentinelAlerts() {
    var s = getState();
    var before = (s.notifications || []).length;
    s.notifications = (s.notifications || []).filter(function (n) {
      return !(isSentinelBotNotifRecord(n) && n.read);
    });
    var removed = before - s.notifications.length;
    if (removed > 0) {
      save();
      notifyListeners();
      if (isCloudSyncEnabled()) pushStateToCloud();
    }
    return { ok: true, removed: removed };
  }

  function setSentinelChatForwarding(enabled) {
    if (!isCommandCenterOwner()) {
      return { ok: false, error: 'Command Center owner access required.' };
    }
    var s = getState();
    s.integrations = s.integrations || {};
    s.integrations.rocketChat = s.integrations.rocketChat || {};
    s.integrations.rocketChat.sentinelChatForwarding = Boolean(enabled);
    save();
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud({ forceFull: true });
    return { ok: true, enabled: Boolean(enabled) };
  }

  function dismissPrevDayBanner(dateKey, employeeId) {
    var s = getState();
    s.dismissedBannerKeys = s.dismissedBannerKeys || {};
    s.dismissedBannerKeys[employeeId + '::' + dateKey] = true;
    notifyListeners();
  }

  function updateNotificationSettings(autoNotifyOnOpen, digestScheduleTime) {
    var s = getState();
    s.autoNotifyOnOpen = !!autoNotifyOnOpen;
    if (digestScheduleTime) s.digestScheduleTime = digestScheduleTime;
    notifyListeners();
  }

  function resetDemo(withDemo) {
    state = withDemo ? Solari.Data.createSeedState({ withDemo: true }) : Solari.Data.createCleanState();
    clearPendingCloudDeltas();
    ensurePreviousDayNotificationForEmployee(state.activeEmployeeId, false);
    notifyListeners();
    return state;
  }

  function exportCsv() {
    var s = getState();
    var tz = s.selectedTimezone;
    var rows = [
      ['Employee', 'Date (' + tz + ')', 'Clock In', 'Clock Out', 'Gross Hours', 'Unpaid Break (m)', 'Paid Break (m)', 'Net Hours', 'Billable Hours', 'Non-Billable Hours', 'Est. Revenue ($)']
    ];

    s.shifts.forEach(function (sh) {
      var emp = s.employees.find(function (e) { return e.id === sh.employeeId; });
      var m = Solari.Time.getShiftMetrics(sh);
      rows.push([
        emp ? emp.name : sh.employeeId,
        Solari.Time.getDateKeyInZone(sh.clockInMs, tz),
        Solari.Time.formatTimeInZone(sh.clockInMs, tz, false),
        sh.clockOutMs ? Solari.Time.formatTimeInZone(sh.clockOutMs, tz, false) : 'Active',
        (m.grossMs / 3600000).toFixed(2),
        Math.round(m.unpaidBreakMs / 60000),
        Math.round(m.paidBreakMs / 60000),
        (m.netWorkedMs / 3600000).toFixed(2),
        (m.billableMs / 3600000).toFixed(2),
        (m.nonBillableMs / 3600000).toFixed(2),
        m.revenue.toFixed(2)
      ]);
    });

    return rows.map(function (r) {
      return r.map(function (cell) {
        var str = String(cell).replace(/"/g, '""');
        return '"' + str + '"';
      }).join(',');
    }).join('\r\n');
  }

  function setTheme(theme) {
    var s = getState();
    var nextTheme = theme === 'dark' ? 'dark' : 'light';
    s.theme = nextTheme;
    try {
      if (global.localStorage) global.localStorage.setItem('solari_theme_pref_v1', nextTheme);
    } catch (e) {}
    notifyListeners();
  }

  function toggleSidebarCollapsed() {
    var s = getState();
    s.sidebarCollapsed = !s.sidebarCollapsed;
    notifyListeners();
  }

  function setShiftApprovalStatus(shiftId, status, opts) {
    var s = getState();
    var sh = s.shifts.find(function (item) { return item.id === shiftId; });
    if (!sh) return;
    sh.approvalStatus = status;
    var options = opts || {};
    var actor = getActiveEmployee();
    sh.approvedBy = actor ? actor.name : '';
    sh.approvedAt = nowMs();
    if (options.signOff && isManagerOrUp()) {
      sh.managerSignOff = {
        by: actor ? actor.name : 'Manager',
        employeeId: actor ? actor.id : '',
        role: getPrimaryEffectiveRole(),
        at: nowMs(),
        note: String(options.note || '').trim() || 'Billable hours verified & signed off'
      };
    }
    markShiftDirty(sh);
    emitAction('timesheetApproval', shiftId + ' -> ' + status);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
  }

  function signOffBillableShift(shiftId, note) {
    if (!isManagerOrUp()) {
      return { ok: false, error: 'Only Managers and up can execute Approval Manager Sign-Off.' };
    }
    var s = getState();
    var sh = (s.shifts || []).find(function (item) { return item.id === shiftId; });
    if (!sh) return { ok: false, error: 'Shift not found.' };
    setShiftApprovalStatus(shiftId, 'Approved', { signOff: true, note: note });
    return { ok: true, shift: sh };
  }

  function approveShiftsBulk(shiftIds) {
    if (!(isSupervisorOrUp() || hasPermission('approve_timesheets'))) {
      return { ok: false, error: 'Supervisor or approval permission required.' };
    }
    var ids = Array.isArray(shiftIds) ? shiftIds : [];
    var s = getState();
    var actor = getActiveEmployee();
    var count = 0;
    ids.forEach(function (shiftId) {
      var sh = (s.shifts || []).find(function (item) { return item && item.id === shiftId; });
      if (!sh || sh.approvalStatus === 'Approved') return;
      sh.approvalStatus = 'Approved';
      sh.approvedBy = actor ? actor.name : '';
      sh.approvedAt = nowMs();
      markShiftDirty(sh);
      count++;
    });
    if (count > 0) {
      emitAction('timesheetApprovalBulk', count + ' shift(s) -> Approved');
      notifyListeners();
      if (isCloudSyncEnabled()) pushStateToCloud();
    }
    return { ok: true, count: count };
  }

  function signOffShiftsBulk(shiftIds, note) {
    if (!isManagerOrUp()) {
      return { ok: false, error: 'Only Managers and up can execute Approval Manager Sign-Off.' };
    }
    var ids = Array.isArray(shiftIds) ? shiftIds : [];
    var s = getState();
    var actor = getActiveEmployee();
    var role = getPrimaryEffectiveRole();
    var cleanNote = String(note || '').trim() || 'Billable cut-off hours verified & signed off';
    var count = 0;
    ids.forEach(function (shiftId) {
      var sh = (s.shifts || []).find(function (item) { return item && item.id === shiftId; });
      if (!sh) return;
      sh.approvalStatus = 'Approved';
      sh.approvedBy = actor ? actor.name : '';
      sh.approvedAt = nowMs();
      sh.managerSignOff = {
        by: actor ? actor.name : 'Manager',
        employeeId: actor ? actor.id : '',
        role: role,
        at: nowMs(),
        note: cleanNote
      };
      markShiftDirty(sh);
      count++;
    });
    if (count > 0) {
      emitAction('timesheetSignOffBulk', count + ' shift(s) signed off');
      notifyListeners();
      if (isCloudSyncEnabled()) pushStateToCloud();
    }
    return { ok: true, count: count };
  }

  function approveShiftExcessHours(shiftId, approved, note) {
    if (!isSupervisorOrUp()) {
      return { ok: false, error: 'Only Supervisor and above can approve or decline overtime hours.' };
    }
    var s = getState();
    var sh = (s.shifts || []).find(function (item) { return item && item.id === shiftId; });
    if (!sh) return { ok: false, error: 'Shift not found.' };
    var actor = getActiveEmployee();
    var nextStatus = approved ? 'Approved' : 'Rejected';
    var tz = s.selectedTimezone || 'America/Los_Angeles';
    var otMap = Solari.Time.computeShiftOvertimeMap ? Solari.Time.computeShiftOvertimeMap(s.shifts || [], s.employees || [], tz, nowMs()) : {};
    var otInfo = otMap[shiftId] || null;
    var eligibleMs = otInfo ? (otInfo.eligibleOtMs || 0) : (Solari.Time.getShiftMetrics(sh, nowMs()).excessBillableMs || 0);
    var prevReq = sh.otRequest && typeof sh.otRequest === 'object' ? sh.otRequest : null;
    var reqMs = (prevReq && Number(prevReq.requestedMs) > 0) ? Number(prevReq.requestedMs) : eligibleMs;
    sh.otRequest = Object.assign({}, prevReq || {
      id: uid('ot'),
      shiftId: sh.id,
      employeeId: sh.employeeId,
      dateKey: Solari.Time.getDateKeyInZone(sh.clockInMs, tz),
      appliedBy: (actor && actor.name) || 'Supervisor',
      appliedById: (actor && actor.id) || '',
      appliedAt: nowMs(),
      reason: String(note || '').trim()
    }, {
      eligibleMs: eligibleMs,
      requestedMs: reqMs,
      requestedHours: Math.round((reqMs / 3600000) * 100) / 100,
      status: nextStatus,
      reviewedBy: actor ? actor.name : 'Supervisor',
      reviewedAt: nowMs(),
      reviewNote: String(note || '').trim()
    });
    sh.excessApprovalStatus = nextStatus;
    sh.excessApprovedBy = actor ? actor.name : 'Supervisor';
    sh.excessApprovedAt = nowMs();
    sh.excessApprovalNote = String(note || '').trim();
    markShiftDirty(sh);
    s.auditTrail = Array.isArray(s.auditTrail) ? s.auditTrail : [];
    var emp = (s.employees || []).find(function (e) { return e && e.id === sh.employeeId; });
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: sh.employeeId || '',
      action: 'Overtime Request ' + nextStatus,
      detail: ((emp && emp.name) || sh.employeeId) + ' (' + (reqMs / 3600000).toFixed(2) + 'h OT): ' + nextStatus + (sh.excessApprovalNote ? (' · ' + sh.excessApprovalNote) : ''),
      actor: (actor && actor.name) || 'Supervisor',
      at: nowMs()
    });
    emitAction('approveShiftExcessHours', shiftId + ' -> ' + nextStatus);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, shift: sh, status: nextStatus };
  }

  function applyOvertimeRequest(shiftId, payload) {
    var s = getState();
    var sh = (s.shifts || []).find(function (item) { return item && item.id === shiftId; });
    if (!sh) return { ok: false, error: 'Shift not found.' };
    var actor = getActiveEmployee();
    if (!isSupervisorOrUp() && (!actor || sh.employeeId !== actor.id)) {
      return { ok: false, error: 'You can only apply overtime on your own shifts.' };
    }
    var tz = s.selectedTimezone || 'America/Los_Angeles';
    var otMap = Solari.Time.computeShiftOvertimeMap ? Solari.Time.computeShiftOvertimeMap(s.shifts || [], s.employees || [], tz, nowMs()) : {};
    var otInfo = otMap[shiftId] || null;
    var eligibleMs = otInfo ? (otInfo.eligibleOtMs || 0) : (Solari.Time.getShiftMetrics(sh, nowMs()).excessBillableMs || 0);
    if (eligibleMs <= 0) {
      return { ok: false, error: 'No eligible overtime (>8h/day or >40h/week) recorded on this shift.' };
    }
    var eligibleHours = Math.round((eligibleMs / 3600000) * 100) / 100;
    var reqHoursInput = payload && payload.requestedHours !== undefined && payload.requestedHours !== ''
      ? Number(payload.requestedHours)
      : eligibleHours;
    if (!Number.isFinite(reqHoursInput) || reqHoursInput <= 0) {
      return { ok: false, error: 'Requested OT hours must be greater than 0.' };
    }
    if (reqHoursInput > eligibleHours + 0.01) {
      reqHoursInput = eligibleHours;
    }
    var reqMs = Math.min(eligibleMs, Math.round(reqHoursInput * 3600000));
    if (reqMs <= 0) reqMs = eligibleMs;
    var reason = String((payload && payload.reason) || '').trim();
    sh.otRequest = {
      id: uid('ot'),
      shiftId: sh.id,
      employeeId: sh.employeeId,
      dateKey: Solari.Time.getDateKeyInZone(sh.clockInMs, tz),
      eligibleMs: eligibleMs,
      dailyOtMs: otInfo ? (otInfo.dailyOtMs || 0) : 0,
      weeklyOtMs: otInfo ? (otInfo.weeklyOtMs || 0) : 0,
      requestedMs: reqMs,
      requestedHours: Math.round((reqMs / 3600000) * 100) / 100,
      reason: reason,
      status: 'Pending',
      appliedBy: actor ? actor.name : 'Employee',
      appliedById: actor ? actor.id : '',
      appliedAt: nowMs()
    };
    sh.excessApprovalStatus = 'Pending';
    markShiftDirty(sh);
    s.auditTrail = Array.isArray(s.auditTrail) ? s.auditTrail : [];
    var emp = (s.employees || []).find(function (e) { return e && e.id === sh.employeeId; });
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: sh.employeeId || '',
      action: 'Overtime Applied',
      detail: ((emp && emp.name) || sh.employeeId) + ' applied ' + sh.otRequest.requestedHours.toFixed(2) + 'h OT on ' + sh.otRequest.dateKey + (reason ? (' · ' + reason) : ''),
      actor: (actor && actor.name) || 'Employee',
      at: nowMs()
    });
    emitAction('applyOvertimeRequest', shiftId + ' (' + sh.otRequest.requestedHours.toFixed(2) + 'h)');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, shift: sh, otRequest: sh.otRequest };
  }

  function cancelOvertimeRequest(shiftId) {
    var s = getState();
    var sh = (s.shifts || []).find(function (item) { return item && item.id === shiftId; });
    if (!sh) return { ok: false, error: 'Shift not found.' };
    var actor = getActiveEmployee();
    var isOwner = Boolean(actor && sh.employeeId === actor.id);
    if (!isOwner && !isSupervisorOrUp()) {
      return { ok: false, error: 'You do not have permission to cancel this OT request.' };
    }
    if (!sh.otRequest) {
      return { ok: false, error: 'No submitted OT request found on this shift.' };
    }
    if (sh.otRequest.status === 'Approved' && !isSupervisorOrUp()) {
      return { ok: false, error: 'Approved OT requests can only be removed by a Supervisor or above.' };
    }
    var prevHrs = Number(sh.otRequest.requestedHours || 0);
    delete sh.otRequest;
    sh.excessApprovalStatus = 'None';
    delete sh.excessApprovedBy;
    delete sh.excessApprovedAt;
    delete sh.excessApprovalNote;
    markShiftDirty(sh);
    s.auditTrail = Array.isArray(s.auditTrail) ? s.auditTrail : [];
    var emp = (s.employees || []).find(function (e) { return e && e.id === sh.employeeId; });
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: sh.employeeId || '',
      action: 'Overtime Request Cancelled',
      detail: ((emp && emp.name) || sh.employeeId) + ' withdrew ' + prevHrs.toFixed(2) + 'h OT request',
      actor: (actor && actor.name) || 'Employee',
      at: nowMs()
    });
    emitAction('cancelOvertimeRequest', shiftId);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, shift: sh };
  }

  function deleteOvertimeRequest(shiftId) {
    if (!isSupervisorOrUp()) {
      return { ok: false, error: 'Only Supervisor and above have permission to delete OT requests.' };
    }
    var s = getState();
    var sh = (s.shifts || []).find(function (item) { return item && item.id === shiftId; });
    if (!sh) return { ok: false, error: 'Shift not found.' };
    var actor = getActiveEmployee();
    var prevHrs = sh.otRequest ? Number(sh.otRequest.requestedHours || 0) : 0;
    delete sh.otRequest;
    sh.excessApprovalStatus = 'None';
    delete sh.excessApprovedBy;
    delete sh.excessApprovedAt;
    delete sh.excessApprovalNote;
    markShiftDirty(sh);
    s.auditTrail = Array.isArray(s.auditTrail) ? s.auditTrail : [];
    var emp = (s.employees || []).find(function (e) { return e && e.id === sh.employeeId; });
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: sh.employeeId || '',
      action: 'Overtime Request Deleted',
      detail: ((emp && emp.name) || sh.employeeId) + ' (' + prevHrs.toFixed(2) + 'h OT) deleted by ' + ((actor && actor.name) || 'Supervisor'),
      actor: (actor && actor.name) || 'Supervisor',
      at: nowMs()
    });
    emitAction('deleteOvertimeRequest', shiftId);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, shift: sh };
  }

  function approveMonthlyExcessHours(monthKey, employeeId, totalHours, weekOf) {
    if (!isManagerOrUp()) {
      return { ok: false, error: 'Only Managers and up can approve hours exceeding 40h/week.' };
    }
    var s = getState();
    s.excessHourApprovals = s.excessHourApprovals || {};
    var key = weekOf ? (monthKey + '::' + employeeId + '::' + weekOf) : (monthKey + '::' + employeeId);
    var hrs = Number(totalHours) || 0;
    s.excessHourApprovals[key] = {
      status: 'Approved',
      monthKey: monthKey,
      weekOf: weekOf || '',
      employeeId: employeeId,
      totalHours: Math.round(hrs * 100) / 100,
      excessHours: Math.max(0, Math.round((hrs - 40) * 100) / 100),
      approvedBy: getActiveEmployee().name,
      approvedRole: getPrimaryEffectiveRole(),
      approvedAt: nowMs()
    };
    emitAction('approveMonthlyExcessHours', employeeId + ' (' + monthKey + (weekOf ? (' · ' + weekOf) : '') + ')');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: s.excessHourApprovals[key] };
  }

  function revokeMonthlyExcessHours(monthKey, employeeId, weekOf) {
    if (!isManagerOrUp()) {
      return { ok: false, error: 'Only Managers and up can modify excess hour approvals.' };
    }
    var s = getState();
    s.excessHourApprovals = s.excessHourApprovals || {};
    if (weekOf) {
      delete s.excessHourApprovals[monthKey + '::' + employeeId + '::' + weekOf];
    } else {
      delete s.excessHourApprovals[monthKey + '::' + employeeId];
      var prefix = monthKey + '::' + employeeId + '::';
      Object.keys(s.excessHourApprovals).forEach(function (k) {
        if (k.indexOf(prefix) === 0) delete s.excessHourApprovals[k];
      });
    }
    emitAction('revokeMonthlyExcessHours', employeeId + ' (' + monthKey + (weekOf ? (' · ' + weekOf) : '') + ')');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true };
  }

  function requestMonthlyBillableSignOff(monthKey, clientName, summary) {
    if (!isManagerOrUp()) {
      return { ok: false, error: 'Only Managers and up can request Admin/CEO sign-off for monthly billables.' };
    }
    var s = getState();
    s.monthlyBillableApprovals = s.monthlyBillableApprovals || {};
    var key = monthKey + '::' + clientName;
    var prev = s.monthlyBillableApprovals[key] || {};
    s.monthlyBillableApprovals[key] = Object.assign({}, prev, {
      status: 'Requested',
      monthKey: monthKey,
      clientName: clientName,
      requestedBy: getActiveEmployee().name,
      requestedRole: getPrimaryEffectiveRole(),
      requestedAt: nowMs(),
      summary: summary || prev.summary || null
    });
    emitAction('requestMonthlyBillableSignOff', clientName + ' (' + monthKey + ')');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: s.monthlyBillableApprovals[key] };
  }

  function signOffMonthlyBillable(monthKey, clientName, decision, note) {
    if (!isAdminOrCeo()) {
      return { ok: false, error: 'Only Admin or CEO can sign off monthly billables to authorize invoice generation.' };
    }
    var s = getState();
    s.monthlyBillableApprovals = s.monthlyBillableApprovals || {};
    var key = monthKey + '::' + clientName;
    var prev = s.monthlyBillableApprovals[key] || {};
    var nextStatus = decision === 'Rejected' ? 'Rejected' : 'Approved';
    var invSeq = Object.keys(s.monthlyBillableApprovals).filter(function (k) {
      return s.monthlyBillableApprovals[k] && s.monthlyBillableApprovals[k].invoiceNumber;
    }).length + 1;
    var invNum = prev.invoiceNumber || ('INV-' + String(monthKey || '2026-01').replace(/-/g, '') + '-' + String(invSeq).padStart(3, '0'));
    s.monthlyBillableApprovals[key] = Object.assign({}, prev, {
      status: nextStatus,
      monthKey: monthKey,
      clientName: clientName,
      approvedBy: getActiveEmployee().name,
      approvedRole: getPrimaryEffectiveRole(),
      approvedAt: nowMs(),
      note: String(note || '').trim() || (nextStatus === 'Approved' ? 'Monthly billables verified & authorized for invoicing' : 'Returned for revision'),
      invoiceNumber: nextStatus === 'Approved' ? invNum : ''
    });
    emitAction('signOffMonthlyBillable', clientName + ' (' + monthKey + ' -> ' + nextStatus + ')');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: s.monthlyBillableApprovals[key] };
  }

  function overrideShiftWorkflowHours(shiftId, workflowName, overrideHours, note) {
    if (!isManagerOrUp()) {
      return { ok: false, error: 'Only Managers and up can override invoice workflow hours.' };
    }
    var hrs = Number(overrideHours);
    if (!isFinite(hrs) || hrs < 0) {
      return { ok: false, error: 'Override hours must be a non-negative number.' };
    }
    var s = getState();
    var sh = (s.shifts || []).find(function (item) { return item.id === shiftId; });
    if (!sh) return { ok: false, error: 'Timesheet shift record not found.' };
    sh.workflowHourOverrides = sh.workflowHourOverrides || {};
    sh.workflowHourOverrides[workflowName] = {
      hours: hrs,
      note: String(note || '').trim(),
      overriddenBy: getActiveEmployee().name,
      overriddenAt: nowMs()
    };
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: sh.employeeId,
      action: 'Invoice Workflow Hours Override',
      detail: workflowName + ' adjusted to ' + hrs.toFixed(2) + 'h' + (note ? (' (' + String(note).trim() + ')') : ''),
      actor: getActiveEmployee().name,
      at: nowMs()
    });
    markShiftDirty(sh);
    emitAction('overrideShiftWorkflowHours', workflowName + ' -> ' + hrs.toFixed(2) + 'h');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, shift: sh };
  }

  function completeInvoiceWorkflowReview(monthKey, clientName, workflowName, summary) {
    if (!isManagerOrUp()) {
      return { ok: false, error: 'Only Managers and up can complete workflow hour reviews.' };
    }
    var s = getState();
    s.monthlyBillableApprovals = s.monthlyBillableApprovals || {};
    var key = monthKey + '::' + clientName;
    var prev = s.monthlyBillableApprovals[key] || {};
    var nextReviews = Object.assign({}, prev.workflowReviews || {});
    nextReviews[workflowName] = {
      status: 'Approved',
      reviewedBy: getActiveEmployee().name,
      reviewedRole: getPrimaryEffectiveRole(),
      reviewedAt: nowMs(),
      totalHours: Number((summary && summary.totalHours) || 0)
    };
    var invSeq = Object.keys(s.monthlyBillableApprovals).filter(function (k) {
      return s.monthlyBillableApprovals[k] && s.monthlyBillableApprovals[k].invoiceNumber;
    }).length + 1;
    var invNum = prev.invoiceNumber || ('INV-' + String(monthKey || '2026-01').replace(/-/g, '') + '-' + String(invSeq).padStart(3, '0'));
    var allApproved = Boolean(summary && summary.allWorkflowsApproved);
    s.monthlyBillableApprovals[key] = Object.assign({}, prev, {
      monthKey: monthKey,
      clientName: clientName,
      workflowReviews: nextReviews,
      invoiceNumber: invNum,
      status: allApproved ? 'Approved' : (prev.status || 'In Review'),
      approvedBy: allApproved ? getActiveEmployee().name : (prev.approvedBy || ''),
      approvedRole: allApproved ? getPrimaryEffectiveRole() : (prev.approvedRole || ''),
      approvedAt: allApproved ? nowMs() : (prev.approvedAt || null)
    });
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: getActiveEmployee().id,
      action: 'Invoice Workflow Reviewed',
      detail: clientName + ' · ' + workflowName + ' (' + monthKey + ') marked Approved',
      actor: getActiveEmployee().name,
      at: nowMs()
    });
    emitAction('completeInvoiceWorkflowReview', clientName + ' · ' + workflowName);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: s.monthlyBillableApprovals[key] };
  }

  function saveAdvanceInvoiceConfig(monthKey, clientName, payload) {
    if (!isManagerOrUp() && !hasPermission('manage_billables')) {
      return { ok: false, error: 'Manager+ role required to configure advance invoices.' };
    }
    var mKey = String(monthKey || '').trim();
    var cName = String(clientName || '').trim();
    if (!mKey || !cName) {
      return { ok: false, error: 'Month key and client name are required.' };
    }
    var s = getState();
    s.advanceInvoices = s.advanceInvoices || {};
    var key = mKey + '::' + cName;
    var prev = s.advanceInvoices[key] || {};
    var p = payload || {};
    var nextStaff = Array.isArray(p.staffLines)
      ? p.staffLines.map(function (ln) {
          return {
            name: String((ln && ln.name) || 'Staffing Service').trim(),
            ftes: Math.max(0, Number(ln && ln.ftes) || 0),
            regularHours: Number(ln && ln.regularHours) || 0,
            otHours: Math.max(0, Number(ln && ln.otHours) || 0),
            rate: Math.max(0, Number(ln && ln.rate) || 0)
          };
        }).filter(function (ln) { return ln.name; })
      : (prev.staffLines || []);
    var nextAdjustments = Array.isArray(p.priorMonthAdjustments)
      ? p.priorMonthAdjustments.map(function (row, idx) {
          var billed = Number(row && row.priorBilledHours) || 0;
          var actual = Number(row && row.priorActualHours) || 0;
          var diff = Math.round((actual - billed) * 100) / 100;
          return {
            id: String((row && row.id) || ('adj-' + idx)),
            serviceDescription: String((row && (row.serviceDescription || row.workflow)) || '').trim(),
            priorBilledHours: billed,
            priorActualHours: actual,
            hoursDiff: diff,
            rate: Math.max(0, Number(row && row.rate) || 0),
            note: String((row && row.note) || '').trim()
          };
        }).filter(function (row) { return row.serviceDescription || Math.abs(row.priorBilledHours) > 0 || Math.abs(row.priorActualHours) > 0; })
      : (Array.isArray(prev.priorMonthAdjustments) ? prev.priorMonthAdjustments : undefined);
    var nextCfg = Object.assign({}, prev, {
      invoiceNumber: p.invoiceNumber !== undefined ? String(p.invoiceNumber || '').trim() : (prev.invoiceNumber || ''),
      invoiceDate: p.invoiceDate !== undefined ? String(p.invoiceDate || '').trim() : (prev.invoiceDate || ''),
      paymentDueDate: p.paymentDueDate !== undefined ? String(p.paymentDueDate || '').trim() : (prev.paymentDueDate || ''),
      terms: p.terms !== undefined ? String(p.terms || '').trim() : (prev.terms || 'Net 30 (Month-Ahead 40h/agent/wk)'),
      billToCompany: p.billToCompany !== undefined ? String(p.billToCompany || '').trim() : (prev.billToCompany || ''),
      attention: p.attention !== undefined ? String(p.attention || '').trim() : (prev.attention || ''),
      address: p.address !== undefined ? String(p.address || '').trim() : (prev.address || ''),
      billingEmail: p.billingEmail !== undefined ? String(p.billingEmail || '').trim() : (prev.billingEmail || ''),
      projectCreditHours: p.projectCreditHours !== undefined ? (Number(p.projectCreditHours) || 0) : (prev.projectCreditHours !== undefined ? Number(prev.projectCreditHours) : 0),
      projectCreditRate: p.projectCreditRate !== undefined ? (Math.max(0, Number(p.projectCreditRate) || 0)) : (prev.projectCreditRate !== undefined ? Number(prev.projectCreditRate) : 7.00),
      projectCreditNote: p.projectCreditNote !== undefined ? String(p.projectCreditNote || '').trim() : (prev.projectCreditNote || ''),
      staffLines: nextStaff,
      remittance: p.remittance ? Object.assign({}, prev.remittance || {}, p.remittance) : (prev.remittance || null),
      updatedAt: nowMs(),
      updatedBy: getActiveEmployee().name
    });
    if (nextAdjustments !== undefined) {
      nextCfg.priorMonthAdjustments = nextAdjustments;
    }
    s.advanceInvoices[key] = nextCfg;
    emitAction('saveAdvanceInvoiceConfig', key + ' · ' + (s.advanceInvoices[key].invoiceNumber || 'Advance'));
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, config: s.advanceInvoices[key] };
  }

  function saveBillablesProjectAdjustments(monthKey, clientName, rows) {
    if (!isManagerOrUp() && !hasPermission('manage_billables')) {
      return { ok: false, error: 'Manager+ role required to save project adjustments.' };
    }
    var mKey = String(monthKey || '').trim();
    var cName = String(clientName || '').trim();
    if (!mKey || !cName) {
      return { ok: false, error: 'Month key and client name are required.' };
    }
    var s = getState();
    s.advanceInvoices = s.advanceInvoices || {};
    var key = mKey + '::' + cName;
    var prev = s.advanceInvoices[key] || {};
    var cleanRows = (Array.isArray(rows) ? rows : []).map(function (row, idx) {
      var billed = Number(row && row.priorBilledHours) || 0;
      var actual = Number(row && row.priorActualHours) || 0;
      var diff = Math.round((actual - billed) * 100) / 100;
      return {
        id: String((row && row.id) || ('adj-' + idx)),
        serviceDescription: String((row && (row.serviceDescription || row.workflow)) || '').trim(),
        priorBilledHours: billed,
        priorActualHours: actual,
        hoursDiff: diff,
        rate: Math.max(0, Number(row && row.rate) || 0),
        note: String((row && row.note) || '').trim()
      };
    }).filter(function (row) {
      return row.serviceDescription || Math.abs(row.priorBilledHours) > 0 || Math.abs(row.priorActualHours) > 0;
    });
    var netHours = Math.round(cleanRows.reduce(function (sum, r) { return sum + r.hoursDiff; }, 0) * 100) / 100;
    var netUsd = cleanRows.reduce(function (sum, r) { return sum + (r.hoursDiff * r.rate); }, 0);
    var weightedRate = Math.abs(netHours) > 0.001
      ? Math.max(0, Math.round((netUsd / netHours) * 100) / 100)
      : (prev.projectCreditRate !== undefined ? Number(prev.projectCreditRate) : 7.00);
    s.advanceInvoices[key] = Object.assign({}, prev, {
      priorMonthAdjustments: cleanRows,
      projectCreditHours: netHours,
      projectCreditRate: weightedRate,
      projectCreditNote: cleanRows.length
        ? ('Prior-Month True-Up (' + cleanRows.length + ' line' + (cleanRows.length === 1 ? '' : 's') + ')')
        : (prev.projectCreditNote || 'Prior-Month Adjustments'),
      updatedAt: nowMs(),
      updatedBy: getActiveEmployee().name
    });
    emitAction('saveBillablesProjectAdjustments', key + ' · ' + (netHours >= 0 ? '+' : '') + netHours.toFixed(2) + 'h');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, adjustments: cleanRows, netHours: netHours, netUsd: Math.round(netUsd * 100) / 100 };
  }

  function parseInvoiceWithAi(payload) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, offline: true, error: 'Cloud sync is required for Gemini AI parsing.' });
    }
    return cloudFetchJson('/api/ai/parse-invoice', 'POST', payload || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'AI invoice parsing failed.' };
    });
  }

  function importPreviousInvoice(record, opts) {
    if (!isManagerOrUp() && !hasPermission('manage_billables')) {
      return { ok: false, error: 'Manager+ role required to import or archive invoices.' };
    }
    var r = record || {};
    var billingMonth = String(r.billingMonth || '').trim();
    if (!/^\d{4}-\d{2}$/.test(billingMonth)) {
      return { ok: false, error: 'Valid billing month (YYYY-MM) is required.' };
    }
    var clientName = String(r.clientName || 'iPermit').trim() || 'iPermit';
    var invoiceNumber = String(r.invoiceNumber || ('INV-' + billingMonth.replace(/-/g, ''))).trim();
    var allowedStatuses = { Draft: true, Sent: true, Paid: true };
    var status = allowedStatuses[r.status] ? r.status : 'Draft';
    var staffLines = (Array.isArray(r.staffLines) ? r.staffLines : []).map(function (ln) {
      return {
        name: String((ln && ln.name) || 'Staffing Service').trim(),
        ftes: Math.max(0, Number(ln && ln.ftes) || 0),
        regularHours: Number(ln && ln.regularHours) || 0,
        otHours: Math.max(0, Number(ln && ln.otHours) || 0),
        rate: Math.max(0, Number(ln && ln.rate) || 0)
      };
    }).filter(function (ln) { return ln.name; });
    var projCredHrs = Number(r.projectCreditHours) || 0;
    var projCredRate = Math.max(0, Number(r.projectCreditRate !== undefined ? r.projectCreditRate : 7.00) || 0);
    var staffHours = staffLines.reduce(function (s, l) { return s + l.regularHours + l.otHours; }, 0);
    var staffUsd = staffLines.reduce(function (s, l) { return s + (l.regularHours + l.otHours) * l.rate; }, 0);
    var totalBilledHours = Math.round((staffHours + projCredHrs) * 100) / 100;
    var totalAmountUsd = Math.round((staffUsd + (projCredHrs * projCredRate)) * 100) / 100;
    var blobId = String(r.blobId || '').trim();
    var rawFileData = (!blobId && typeof r.fileData === 'string' && r.fileData.length <= 250000) ? r.fileData : '';
    var syncToBilling = !opts || opts.syncToBillingMonth !== false;

    var s = getState();
    s.invoiceArchive = Array.isArray(s.invoiceArchive) ? s.invoiceArchive : [];
    var existingIdx = s.invoiceArchive.findIndex(function (x) {
      if (!x) return false;
      if (r.id && x.id === r.id) return true;
      return String(x.invoiceNumber || '').toLowerCase() === invoiceNumber.toLowerCase() &&
        x.billingMonth === billingMonth &&
        String(x.clientName || '').toLowerCase() === clientName.toLowerCase();
    });
    var now = nowMs();
    var actor = getActiveEmployee().name;
    var prevRec = existingIdx !== -1 ? s.invoiceArchive[existingIdx] : null;
    var nextRec = {
      id: (prevRec && prevRec.id) || r.id || uid('inva'),
      invoiceNumber: invoiceNumber,
      billingMonth: billingMonth,
      clientName: clientName,
      invoiceDate: String(r.invoiceDate || (prevRec && prevRec.invoiceDate) || '').trim(),
      paymentDueDate: String(r.paymentDueDate || (prevRec && prevRec.paymentDueDate) || '').trim(),
      terms: String(r.terms || (prevRec && prevRec.terms) || 'Net 30 (Month-Ahead 40h/agent/wk)').trim(),
      status: status,
      sentAt: status === 'Sent' ? ((prevRec && prevRec.sentAt) || now) : (prevRec ? prevRec.sentAt || null : null),
      paidAt: status === 'Paid' ? ((prevRec && prevRec.paidAt) || now) : (prevRec ? prevRec.paidAt || null : null),
      source: String(r.source || (prevRec && prevRec.source) || 'import').trim(),
      staffLines: staffLines,
      projectCreditHours: projCredHrs,
      projectCreditRate: projCredRate,
      projectCreditNote: String(r.projectCreditNote || '').trim(),
      totalBilledHours: totalBilledHours,
      totalAmountUsd: totalAmountUsd,
      notes: String(r.notes || '').trim(),
      blobId: blobId || (prevRec && prevRec.blobId) || '',
      fileName: String(r.fileName || (prevRec && prevRec.fileName) || '').trim(),
      mimeType: String(r.mimeType || (prevRec && prevRec.mimeType) || '').trim(),
      fileSize: Number(r.fileSize || (prevRec && prevRec.fileSize) || 0) || 0,
      fileData: blobId ? '' : (rawFileData || (prevRec && !prevRec.blobId ? prevRec.fileData || '' : '')),
      syncedToBillingMonth: Boolean(syncToBilling || (prevRec && prevRec.syncedToBillingMonth)),
      importedAt: (prevRec && prevRec.importedAt) || now,
      updatedAt: now,
      importedBy: actor
    };
    if (existingIdx !== -1) {
      s.invoiceArchive[existingIdx] = nextRec;
    } else {
      s.invoiceArchive.unshift(nextRec);
    }
    s.invoiceArchive.sort(function (a, b) {
      return String((b && b.billingMonth) || '').localeCompare(String((a && a.billingMonth) || '')) ||
        (Number((b && b.importedAt) || 0) - Number((a && a.importedAt) || 0));
    });

    if (syncToBilling) {
      s.advanceInvoices = s.advanceInvoices || {};
      var advKey = billingMonth + '::' + clientName;
      var prevAdv = s.advanceInvoices[advKey] || {};
      s.advanceInvoices[advKey] = Object.assign({}, prevAdv, {
        invoiceNumber: invoiceNumber,
        invoiceDate: nextRec.invoiceDate || prevAdv.invoiceDate || '',
        paymentDueDate: nextRec.paymentDueDate || prevAdv.paymentDueDate || '',
        terms: nextRec.terms || prevAdv.terms || 'Net 30 (Month-Ahead 40h/agent/wk)',
        billToCompany: String(r.billToCompany || prevAdv.billToCompany || (clientName === 'iPermit' ? 'iPermit USA' : clientName)),
        attention: String(r.attention || prevAdv.attention || ''),
        billingEmail: String(r.billingEmail || prevAdv.billingEmail || ''),
        address: String(r.address || prevAdv.address || ''),
        staffLines: staffLines.length ? staffLines : (prevAdv.staffLines || []),
        projectCreditHours: projCredHrs,
        projectCreditRate: projCredRate,
        projectCreditNote: nextRec.projectCreditNote || prevAdv.projectCreditNote || 'Prior-Month Adjustments',
        updatedAt: now,
        updatedBy: actor
      });
    }
    emitAction('importPreviousInvoice', invoiceNumber + ' · ' + billingMonth + ' (' + clientName + ')');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: nextRec, syncedToBillingMonth: syncToBilling };
  }

  function updateArchivedInvoiceStatus(archiveId, nextStatus) {
    if (!isManagerOrUp() && !hasPermission('manage_billables')) {
      return { ok: false, error: 'Manager+ role required to update archived invoice status.' };
    }
    var allowed = { Draft: true, Sent: true, Paid: true };
    if (!allowed[nextStatus]) return { ok: false, error: 'Invalid status.' };
    var s = getState();
    var rec = (s.invoiceArchive || []).find(function (x) { return x && x.id === archiveId; });
    if (!rec) return { ok: false, error: 'Archived invoice not found.' };
    var now = nowMs();
    rec.status = nextStatus;
    if (nextStatus === 'Sent') rec.sentAt = rec.sentAt || now;
    if (nextStatus === 'Paid') rec.paidAt = rec.paidAt || now;
    rec.updatedAt = now;
    emitAction('updateArchivedInvoiceStatus', rec.invoiceNumber + ' → ' + nextStatus);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: rec };
  }

  function deleteArchivedInvoice(archiveId) {
    if (!isManagerOrUp() && !hasPermission('manage_billables')) {
      return { ok: false, error: 'Manager+ role required to delete archived invoices.' };
    }
    var s = getState();
    var before = (s.invoiceArchive || []).length;
    var target = (s.invoiceArchive || []).find(function (x) { return x && x.id === archiveId; });
    s.invoiceArchive = (s.invoiceArchive || []).filter(function (x) { return x && x.id !== archiveId; });
    if (s.invoiceArchive.length === before) return { ok: false, error: 'Archived invoice not found.' };
    s.deletedInvoiceArchiveIds = Array.isArray(s.deletedInvoiceArchiveIds) ? s.deletedInvoiceArchiveIds : [];
    if (s.deletedInvoiceArchiveIds.indexOf(archiveId) === -1) s.deletedInvoiceArchiveIds.push(archiveId);
    emitAction('deleteArchivedInvoice', (target && target.invoiceNumber) || archiveId);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true };
  }

  function sanitizeBillingUrl(raw) {
    var u = String(raw || '').trim();
    if (!u) return '';
    return /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : '';
  }

  function getDefaultOpexSubscriptions() {
    var nowIso = new Date().toISOString();
    return [
      {
        id: 'opex-google-antigravity',
        name: 'Google Antigravity (AI Coding & Agent Platform)',
        vendor: 'Google',
        category: 'AI & Dev Tools',
        techType: 'Agentic / AI',
        purpose: 'Primary AI agent development account (update tier: AI Pro $19.99/mo, AI Ultra $99.99/mo, Team Standard $25/mo, or Team Premium $125/mo)',
        billingCycle: 'monthly',
        currency: 'USD',
        monthlyAmount: 19.99,
        yearlyAmount: 239.88,
        billingDay: 1,
        billingTime: '09:00',
        billingTimezone: 'Asia/Manila',
        nextDueDate: '2027-01-01',
        paymentMethod: 'Google Pay',
        paymentAccount: 'Google Account Billing (update plan/card)',
        billingUrl: 'https://one.google.com/settings',
        autoRenew: true,
        status: 'Active',
        notes: 'Verify exact Antigravity plan in Settings / Google One Billing (Pro $19.99/mo vs Ultra $99.99/mo vs Workspace Team).',
        updatedAt: nowIso
      },
      {
        id: 'opex-hetzner-cax11',
        name: 'Hetzner Cloud — CAX11 ARM64 (4 GB RAM)',
        vendor: 'Hetzner',
        category: 'Infrastructure',
        techType: 'Host Server',
        purpose: '24/7 Rocket.Chat 9.1 + MongoDB 7.0 + Cloudflare Tunnel (5.222.152.148, Falkenstein)',
        billingCycle: 'monthly',
        currency: 'USD',
        monthlyAmount: 7.59,
        yearlyAmount: 91.08,
        billingDay: 29,
        billingTime: '09:00',
        billingTimezone: 'Europe/Berlin',
        nextDueDate: '2027-01-29',
        paymentMethod: 'PayPal',
        paymentAccount: 'Manual monthly invoice via PayPal',
        billingUrl: 'https://accounts.hetzner.com/invoice',
        autoRenew: false,
        status: 'Active',
        notes: '$6.99 CAX11 + ~$0.60 IPv4. Hetzner emails monthly invoice for manual PayPal payment.',
        updatedAt: nowIso
      },
      {
        id: 'opex-vultr-vpn',
        name: 'Vultr Cloud Compute — US VPN Server (1 GB)',
        vendor: 'Vultr',
        category: 'Infrastructure',
        techType: 'VPN',
        purpose: 'WireGuard VPN (149.28.85.209 · us-vpn.solaristaffing.net) + watchdog',
        billingCycle: 'monthly',
        currency: 'USD',
        monthlyAmount: 6.00,
        yearlyAmount: 72.00,
        billingDay: 1,
        billingTime: '08:00',
        billingTimezone: 'UTC',
        nextDueDate: '2027-01-01',
        paymentMethod: 'Credit / Debit Card',
        paymentAccount: 'Vultr Billing (confirm $5 Regular vs $6 High Perf)',
        billingUrl: 'https://my.vultr.com/billing/',
        autoRenew: true,
        status: 'Active',
        notes: 'Capped at 672 hrs/mo. Automated backups add +20% if enabled.',
        updatedAt: nowIso
      },
      {
        id: 'opex-us-isp-proxy',
        name: 'US Residential ISP Proxy (Los Angeles)',
        vendor: 'ISP Proxy Provider',
        category: 'Networking & Proxy',
        techType: 'Residential Proxy',
        purpose: 'Dedicated Los Angeles SOCKS5 IP (207.97.186.236) for VBH & eTRAKiT portals',
        billingCycle: 'monthly',
        currency: 'USD',
        monthlyAmount: 15.00,
        yearlyAmount: 180.00,
        billingDay: 1,
        billingTime: '09:00',
        billingTimezone: 'America/Los_Angeles',
        nextDueDate: '2027-01-01',
        paymentMethod: 'Credit / Debit Card',
        paymentAccount: 'Update with provider name & card',
        billingUrl: '',
        autoRenew: true,
        status: 'Active',
        notes: 'Placeholder estimate ($15/mo) — edit with your exact proxy provider & invoice amount.',
        updatedAt: nowIso
      },
      {
        id: 'opex-cf-domain-solari',
        name: 'Cloudflare Registrar — solaristaffing.net',
        vendor: 'Cloudflare',
        category: 'Domains & Email',
        techType: 'Domain / DNS',
        purpose: 'Primary ERP, QA, API, VPN & Team Chat domain registration',
        billingCycle: 'yearly',
        currency: 'USD',
        monthlyAmount: 0.87,
        yearlyAmount: 10.44,
        billingDay: 2,
        billingTime: '21:18',
        billingTimezone: 'UTC',
        nextDueDate: '2027-12-02',
        paymentMethod: 'Credit / Debit Card',
        paymentAccount: 'Cloudflare Billing (auto-renew ON)',
        billingUrl: 'https://dash.cloudflare.com/9af29ef919bfeeb7ebe97a46a7300402/billing/payment-info',
        autoRenew: true,
        status: 'Active',
        notes: 'Registered 2026-12-02; auto-renews 2027-12-02 at wholesale Cloudflare rate.',
        updatedAt: nowIso
      },
      {
        id: 'opex-cf-workers-stack',
        name: 'Cloudflare Workers / D1 / KV / R2 / DO',
        vendor: 'Cloudflare',
        category: 'Infrastructure',
        techType: 'Host Server',
        purpose: 'Hosts solari-prod-site, solari-qa-site, solari-sync-api, D1, KV, R2, Durable Objects, Tunnels & Email',
        billingCycle: 'monthly',
        currency: 'USD',
        monthlyAmount: 5.00,
        yearlyAmount: 60.00,
        billingDay: 1,
        billingTime: '00:00',
        billingTimezone: 'UTC',
        nextDueDate: '2027-01-01',
        paymentMethod: 'Credit / Debit Card',
        paymentAccount: 'Cloudflare Billing',
        billingUrl: 'https://dash.cloudflare.com/9af29ef919bfeeb7ebe97a46a7300402/billing/payment-info',
        autoRenew: true,
        status: 'Active',
        notes: 'Workers Paid base plan ($5/mo). Set to $0.00 if running on Cloudflare Workers Free tier.',
        updatedAt: nowIso
      },
      {
        id: 'opex-google-workspace',
        name: 'Google Workspace (@solaristaffing.com)',
        vendor: 'Google',
        category: 'Domains & Email',
        techType: 'Email & Workspace',
        purpose: 'Business email (jp@, jmansueto@, daryl@), Google Drive & Docs',
        billingCycle: 'monthly',
        currency: 'USD',
        monthlyAmount: 14.40,
        yearlyAmount: 172.80,
        billingDay: 1,
        billingTime: '09:00',
        billingTimezone: 'America/Los_Angeles',
        nextDueDate: '2027-01-01',
        paymentMethod: 'Credit / Debit Card',
        paymentAccount: 'Google Workspace Admin Billing',
        billingUrl: 'https://admin.google.com/ac/billing/accounts',
        autoRenew: true,
        status: 'Active',
        notes: 'Estimate based on Starter seats ($7.20/user flex) — update with exact seat count & tier.',
        updatedAt: nowIso
      },
      {
        id: 'opex-gemini-api',
        name: 'Gemini API (Google AI Studio)',
        vendor: 'Google',
        category: 'AI & Dev Tools',
        techType: 'Agentic / AI',
        purpose: 'Worker GEMINI_API_KEY: ID verification, Invoice PDF parser, AI Interviews, Site Plan AI',
        billingCycle: 'monthly',
        currency: 'USD',
        monthlyAmount: 5.00,
        yearlyAmount: 60.00,
        billingDay: 1,
        billingTime: '00:00',
        billingTimezone: 'America/Los_Angeles',
        nextDueDate: '2027-01-01',
        paymentMethod: 'Credit / Debit Card',
        paymentAccount: 'Google Cloud Billing (Usage-Based)',
        billingUrl: 'https://console.cloud.google.com/billing',
        autoRenew: true,
        status: 'Usage-Based',
        notes: 'Pay-as-you-go token billing (mostly covered by free/low-cost gemini-2.5-flash tier).',
        updatedAt: nowIso
      },
      {
        id: 'opex-clerk-auth',
        name: 'Clerk Authentication (Prod & QA SSO)',
        vendor: 'Clerk',
        category: 'Auth & SaaS',
        techType: 'Auth / SSO',
        purpose: 'JWT auth, user invites, login & session management for ERP & QA',
        billingCycle: 'monthly',
        currency: 'USD',
        monthlyAmount: 0.00,
        yearlyAmount: 0.00,
        billingDay: 1,
        billingTime: '00:00',
        billingTimezone: 'UTC',
        nextDueDate: '',
        paymentMethod: 'Free Tier',
        paymentAccount: 'Hobby / Free (up to 10,000 MAU)',
        billingUrl: 'https://dashboard.clerk.com/',
        autoRenew: false,
        status: 'Free Tier',
        notes: 'No charge under 10,000 monthly active users.',
        updatedAt: nowIso
      },
      {
        id: 'opex-airtable-api',
        name: 'Airtable Read-Only API (iPermit Bases)',
        vendor: 'Airtable',
        category: 'Auth & SaaS',
        techType: 'Database / API',
        purpose: 'Live City/Contractor codebook sync for Final Inspection & Permit Studio',
        billingCycle: 'monthly',
        currency: 'USD',
        monthlyAmount: 0.00,
        yearlyAmount: 0.00,
        billingDay: 1,
        billingTime: '00:00',
        billingTimezone: 'UTC',
        nextDueDate: '',
        paymentMethod: 'Free Tier',
        paymentAccount: 'Client-hosted (iPermit PAT)',
        billingUrl: 'https://airtable.com/account',
        autoRenew: false,
        status: 'Free Tier',
        notes: 'Billed to client workspace; Solari uses read-only PAT.',
        updatedAt: nowIso
      },
      {
        id: 'opex-github-repo',
        name: 'GitHub (solaristaffing-erp/Solari)',
        vendor: 'GitHub',
        category: 'AI & Dev Tools',
        techType: 'Code & CI/CD',
        purpose: 'Source control for main (Prod) & qa branches + deployment commit tracking',
        billingCycle: 'monthly',
        currency: 'USD',
        monthlyAmount: 0.00,
        yearlyAmount: 0.00,
        billingDay: 1,
        billingTime: '00:00',
        billingTimezone: 'UTC',
        nextDueDate: '',
        paymentMethod: 'Free Tier',
        paymentAccount: 'GitHub Free Organization',
        billingUrl: 'https://github.com/settings/billing',
        autoRenew: false,
        status: 'Free Tier',
        notes: 'Private repositories & Git operations included free.',
        updatedAt: nowIso
      },
      {
        id: 'opex-rocketchat-jitsi',
        name: 'Rocket.Chat Community & Jitsi Meet',
        vendor: 'Rocket.Chat / Jitsi',
        category: 'Auth & SaaS',
        techType: 'Team Chat & Video',
        purpose: 'Team messaging (self-hosted on Hetzner) & meet.jit.si video conferencing',
        billingCycle: 'monthly',
        currency: 'USD',
        monthlyAmount: 0.00,
        yearlyAmount: 0.00,
        billingDay: 1,
        billingTime: '00:00',
        billingTimezone: 'UTC',
        nextDueDate: '',
        paymentMethod: 'Free Tier',
        paymentAccount: 'Self-hosted OSS (no license fee)',
        billingUrl: 'https://accounts.hetzner.com/invoice',
        autoRenew: false,
        status: 'Free Tier',
        notes: 'Infrastructure cost tracked separately under Hetzner Cloud CAX11.',
        updatedAt: nowIso
      }
    ];
  }

  function getOpexSubscriptions() {
    var s = getState();
    return Array.isArray(s.opexSubscriptions) ? s.opexSubscriptions.slice() : [];
  }

  function normalizeOpexRecord(raw, existing) {
    var base = existing || {};
    var cycle = String(raw.billingCycle !== undefined ? raw.billingCycle : (base.billingCycle || 'monthly')).toLowerCase() === 'yearly'
      ? 'yearly'
      : 'monthly';
    var currency = String(raw.currency !== undefined ? raw.currency : (base.currency || 'USD')).toUpperCase();
    if (['USD', 'PHP', 'EUR'].indexOf(currency) === -1) currency = 'USD';

    var rawMonthly = raw.monthlyAmount !== undefined && raw.monthlyAmount !== '' ? Number(raw.monthlyAmount) : Number(base.monthlyAmount || 0);
    var rawYearly = raw.yearlyAmount !== undefined && raw.yearlyAmount !== '' ? Number(raw.yearlyAmount) : Number(base.yearlyAmount || 0);
    var monthlyAmt = (!isNaN(rawMonthly) && rawMonthly >= 0) ? Math.round(rawMonthly * 100) / 100 : 0;
    var yearlyAmt = (!isNaN(rawYearly) && rawYearly >= 0) ? Math.round(rawYearly * 100) / 100 : 0;
    if (monthlyAmt > 0 && yearlyAmt === 0) yearlyAmt = Math.round(monthlyAmt * 12 * 100) / 100;
    if (yearlyAmt > 0 && monthlyAmt === 0) monthlyAmt = Math.round((yearlyAmt / 12) * 100) / 100;

    var dayNum = Number(raw.billingDay !== undefined ? raw.billingDay : (base.billingDay || 1));
    if (isNaN(dayNum) || dayNum < 1) dayNum = 1;
    if (dayNum > 31) dayNum = 31;

    var timeRaw = String(raw.billingTime !== undefined ? raw.billingTime : (base.billingTime || '09:00')).trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(timeRaw)) timeRaw = '09:00';

    var tzRaw = String(raw.billingTimezone !== undefined ? raw.billingTimezone : (base.billingTimezone || 'Asia/Manila')).trim() || 'Asia/Manila';
    var validStatuses = ['Active', 'Free Tier', 'Usage-Based', 'Paused', 'Cancelled'];
    var statusRaw = String(raw.status !== undefined ? raw.status : (base.status || 'Active')).trim();
    if (validStatuses.indexOf(statusRaw) === -1) statusRaw = 'Active';

    return {
      id: String(raw.id || base.id || uid('opex')),
      name: String(raw.name !== undefined ? raw.name : (base.name || '')).trim(),
      vendor: String(raw.vendor !== undefined ? raw.vendor : (base.vendor || '')).trim(),
      category: String(raw.category !== undefined ? raw.category : (base.category || 'Infrastructure')).trim() || 'Infrastructure',
      techType: String(raw.techType !== undefined ? raw.techType : (base.techType || 'Other')).trim() || 'Other',
      purpose: String(raw.purpose !== undefined ? raw.purpose : (base.purpose || '')).trim(),
      billingCycle: cycle,
      currency: currency,
      monthlyAmount: monthlyAmt,
      yearlyAmount: yearlyAmt,
      billingDay: Math.floor(dayNum),
      billingTime: timeRaw,
      billingTimezone: tzRaw,
      nextDueDate: String(raw.nextDueDate !== undefined ? raw.nextDueDate : (base.nextDueDate || '')).trim(),
      paymentMethod: String(raw.paymentMethod !== undefined ? raw.paymentMethod : (base.paymentMethod || 'Credit / Debit Card')).trim() || 'Credit / Debit Card',
      paymentAccount: String(raw.paymentAccount !== undefined ? raw.paymentAccount : (base.paymentAccount || '')).trim(),
      billingUrl: sanitizeBillingUrl(raw.billingUrl !== undefined ? raw.billingUrl : (base.billingUrl || '')),
      autoRenew: raw.autoRenew !== undefined ? Boolean(raw.autoRenew) : Boolean(base.autoRenew),
      status: statusRaw,
      notes: String(raw.notes !== undefined ? raw.notes : (base.notes || '')).trim(),
      lastPaidDate: String(raw.lastPaidDate !== undefined ? raw.lastPaidDate : (base.lastPaidDate || '')).trim(),
      lastPaidMode: String(raw.lastPaidMode !== undefined ? raw.lastPaidMode : (base.lastPaidMode || '')).trim(),
      paymentHistory: Array.isArray(raw.paymentHistory) ? raw.paymentHistory.slice(0, 24) : (Array.isArray(base.paymentHistory) ? base.paymentHistory.slice(0, 24) : []),
      updatedAt: new Date(nowMs()).toISOString()
    };
  }

  function saveOpexSubscription(payload) {
    if (!isManagerOrUp() && !hasPermission('view_billables')) {
      return { ok: false, error: 'Permission denied: Manager or Finance access required.' };
    }
    var p = payload || {};
    if (!String(p.name || '').trim()) {
      return { ok: false, error: 'Service / subscription name is required.' };
    }
    var s = getState();
    s.opexSubscriptions = Array.isArray(s.opexSubscriptions) ? s.opexSubscriptions : [];
    s.opexSeeded = true;
    var existingIdx = p.id ? s.opexSubscriptions.findIndex(function (x) { return x && x.id === p.id; }) : -1;
    var existing = existingIdx !== -1 ? s.opexSubscriptions[existingIdx] : null;
    var rec = normalizeOpexRecord(p, existing);
    if (existingIdx !== -1) {
      s.opexSubscriptions[existingIdx] = rec;
    } else {
      s.opexSubscriptions.unshift(rec);
    }
    var actor = getActiveEmployee();
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: actor ? actor.id : '',
      action: existing ? 'OpEx Subscription Updated' : 'OpEx Subscription Added',
      detail: rec.name + ' (' + rec.billingCycle + ' · ' + rec.currency + ' ' + (rec.billingCycle === 'yearly' ? rec.yearlyAmount : rec.monthlyAmount) + ' · ' + rec.paymentMethod + ')',
      actor: actor ? actor.name : 'Manager',
      at: nowMs()
    });
    localStateMutationSeq++;
    markFullSyncDirty();
    emitAction('saveOpexSubscription', rec.name);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: rec };
  }

  function toggleOpexBillingCycle(id, nextCycle) {
    if (!isManagerOrUp() && !hasPermission('view_billables')) {
      return { ok: false, error: 'Permission denied: Manager or Finance access required.' };
    }
    var s = getState();
    var rec = (s.opexSubscriptions || []).find(function (x) { return x && x.id === id; });
    if (!rec) return { ok: false, error: 'Subscription not found.' };
    var target = (nextCycle === 'yearly' || nextCycle === 'monthly')
      ? nextCycle
      : (rec.billingCycle === 'yearly' ? 'monthly' : 'yearly');
    rec.billingCycle = target;
    rec.updatedAt = new Date(nowMs()).toISOString();
    localStateMutationSeq++;
    markFullSyncDirty();
    emitAction('toggleOpexBillingCycle', rec.name + ' → ' + target);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: rec };
  }

  function updateOpexPaymentMethod(id, paymentMethod, paymentAccount, autoRenew, billingUrl) {
    if (!isManagerOrUp() && !hasPermission('view_billables')) {
      return { ok: false, error: 'Permission denied: Manager or Finance access required.' };
    }
    var s = getState();
    var rec = (s.opexSubscriptions || []).find(function (x) { return x && x.id === id; });
    if (!rec) return { ok: false, error: 'Subscription not found.' };
    rec.paymentMethod = String(paymentMethod || rec.paymentMethod || 'Credit / Debit Card').trim();
    if (paymentAccount !== undefined) rec.paymentAccount = String(paymentAccount || '').trim();
    if (autoRenew !== undefined) rec.autoRenew = Boolean(autoRenew);
    if (billingUrl !== undefined) rec.billingUrl = sanitizeBillingUrl(billingUrl);
    rec.updatedAt = new Date(nowMs()).toISOString();
    var actor = getActiveEmployee();
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: actor ? actor.id : '',
      action: 'OpEx Payment Method Updated',
      detail: rec.name + ' → ' + rec.paymentMethod + (rec.paymentAccount ? (' (' + rec.paymentAccount + ')') : ''),
      actor: actor ? actor.name : 'Manager',
      at: nowMs()
    });
    localStateMutationSeq++;
    markFullSyncDirty();
    emitAction('updateOpexPaymentMethod', rec.name);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: rec };
  }

  function isExecutiveOrUp() {
    return isAdminOrCeo();
  }

  function getOpexAlertConfig() {
    var s = getState();
    var raw = (s.integrations && s.integrations.opexAlertConfig && typeof s.integrations.opexAlertConfig === 'object')
      ? s.integrations.opexAlertConfig
      : {};
    var days = raw.daysBeforeDue !== undefined ? Number(raw.daysBeforeDue) : 5;
    return {
      enabled: raw.enabled !== false,
      daysBeforeDue: (!isNaN(days) && days >= 1) ? Math.min(30, Math.floor(days)) : 5,
      updatedAt: String(raw.updatedAt || '')
    };
  }

  function setOpexAlertConfig(patch) {
    if (!isExecutiveOrUp()) {
      return { ok: false, error: 'Permission denied: Executive, Admin, or CEO access required.' };
    }
    var s = getState();
    s.integrations = s.integrations || {};
    var prev = getOpexAlertConfig();
    var p = patch || {};
    var nextDays = prev.daysBeforeDue;
    if (p.daysBeforeDue !== undefined && p.daysBeforeDue !== '') {
      var parsedDays = Number(p.daysBeforeDue);
      if (!isNaN(parsedDays) && parsedDays >= 1) {
        nextDays = Math.min(30, Math.floor(parsedDays));
      }
    }
    s.integrations.opexAlertConfig = {
      enabled: p.enabled !== undefined ? Boolean(p.enabled) : prev.enabled,
      daysBeforeDue: nextDays,
      updatedAt: new Date(nowMs()).toISOString()
    };
    localStateMutationSeq++;
    markFullSyncDirty();
    emitAction('setOpexAlertConfig', (s.integrations.opexAlertConfig.enabled ? 'on' : 'off') + ',' + nextDays + 'd');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, config: Object.assign({}, s.integrations.opexAlertConfig) };
  }

  function getOpexDueSoonItems(daysOverride) {
    var s = getState();
    var cfg = getOpexAlertConfig();
    var threshold = daysOverride !== undefined ? Number(daysOverride) : cfg.daysBeforeDue;
    if (isNaN(threshold) || threshold < 0) threshold = 5;
    var fxRate = Number(s.usdToPhpRate) || 56.5;
    var tz = s.selectedTimezone || 'Asia/Manila';
    var todayKey = Solari.Time && Solari.Time.getDateKeyInZone ? Solari.Time.getDateKeyInZone(nowMs(), tz) : new Date(nowMs()).toISOString().slice(0, 10);
    var todayMs = Date.parse(todayKey + 'T00:00:00Z');
    var out = [];
    (s.opexSubscriptions || []).forEach(function (it) {
      if (!it || it.status === 'Free Tier' || it.status === 'Paused' || it.status === 'Cancelled') return;
      var activeAmt = it.billingCycle === 'yearly' ? Number(it.yearlyAmount || 0) : Number(it.monthlyAmount || 0);
      if (activeAmt <= 0) return;
      if (!it.nextDueDate || !/^\d{4}-\d{2}-\d{2}$/.test(it.nextDueDate)) return;
      var dueMs = Date.parse(it.nextDueDate + 'T00:00:00Z');
      var diffDays = Math.round((dueMs - todayMs) / 86400000);
      if (diffDays <= threshold) {
        var cur = String(it.currency || 'USD').toUpperCase();
        var amtUsd = cur === 'PHP' ? (activeAmt / fxRate) : (cur === 'EUR' ? (activeAmt * 1.08) : activeAmt);
        out.push({
          item: it,
          dueDate: it.nextDueDate,
          daysUntilDue: diffDays,
          amountUsd: Math.round(amtUsd * 100) / 100,
          amountPhp: Math.round(amtUsd * fxRate)
        });
      }
    });
    out.sort(function (a, b) {
      if (a.daysUntilDue !== b.daysUntilDue) return a.daysUntilDue - b.daysUntilDue;
      return String(a.item.billingTime || '09:00').localeCompare(String(b.item.billingTime || '09:00'));
    });
    return out;
  }

  function ensureOpexDueNotifications() {
    if (!isExecutiveOrUp()) return [];
    var cfg = getOpexAlertConfig();
    if (!cfg.enabled) return [];
    var s = getState();
    var emp = getActiveEmployee();
    if (!emp) return [];
    var dueList = getOpexDueSoonItems(cfg.daysBeforeDue);
    if (!dueList.length) return [];
    s.notifications = Array.isArray(s.notifications) ? s.notifications : [];
    var added = [];
    dueList.forEach(function (entry) {
      var it = entry.item;
      var dedupeKey = 'opex-due::' + emp.id + '::' + it.id + '::' + entry.dueDate;
      if (s.notifications.some(function (n) { return n && n.dedupeKey === dedupeKey; })) return;
      var whenTxt = entry.daysUntilDue < 0
        ? ('OVERDUE by ' + Math.abs(entry.daysUntilDue) + 'd')
        : (entry.daysUntilDue === 0 ? 'DUE TODAY' : ('Due in ' + entry.daysUntilDue + 'd'));
      var notif = {
        id: uid('notif'),
        dedupeKey: dedupeKey,
        employeeId: emp.id,
        employeeName: emp.name,
        dateKey: entry.dueDate,
        timeZone: it.billingTimezone || s.selectedTimezone || 'Asia/Manila',
        title: 'OpEx Payable ' + whenTxt + ' — ' + it.name,
        message: it.name + ' (' + (it.billingCycle === 'yearly' ? 'Yearly' : 'Monthly') + ') is ' + whenTxt.toLowerCase() +
          ' on ' + entry.dueDate + ' at ' + (it.billingTime || '09:00') + ' (' + (it.billingTimezone || 'Asia/Manila') + '). Amount: $' +
          entry.amountUsd.toFixed(2) + ' USD (≈ ₱' + entry.amountPhp.toLocaleString('en-US') + ' PHP). Payment: ' + it.paymentMethod + '.',
        channel: 'OpEx Billing Alert',
        read: false,
        dispatchedAt: nowMs()
      };
      s.notifications.unshift(notif);
      added.push(notif);
    });
    if (added.length) {
      save();
    }
    return added;
  }

  function dismissOpexDueBanner(dateKey) {
    var s = getState();
    s.dismissedBannerKeys = s.dismissedBannerKeys || {};
    s.dismissedBannerKeys['opex-due-banner::' + dateKey] = true;
    notifyListeners();
  }

  function advanceOpexDueDate(currentDateKey, cycle, billingDay) {
    var parts = String(currentDateKey || '').split('-').map(Number);
    if (parts.length !== 3 || !parts[0] || !parts[1]) {
      return String(currentDateKey || '');
    }
    var y = parts[0];
    var m = parts[1];
    var targetDay = Number(billingDay) || parts[2] || 1;
    if (String(cycle || 'monthly').toLowerCase() === 'yearly') {
      y += 1;
    } else {
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
    var lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    var clampedDay = Math.max(1, Math.min(lastDay, targetDay));
    return y + '-' + String(m).padStart(2, '0') + '-' + String(clampedDay).padStart(2, '0');
  }

  function autoAdvancePaidOpexDueDates(stateObj) {
    var s = stateObj || getState();
    if (!s || !Array.isArray(s.opexSubscriptions)) return [];
    var tz = s.selectedTimezone || 'Asia/Manila';
    var todayKey = (Solari.Time && Solari.Time.getDateKeyInZone)
      ? Solari.Time.getDateKeyInZone(nowMs(), tz)
      : new Date(nowMs()).toISOString().slice(0, 10);
    var advanced = [];
    s.opexSubscriptions.forEach(function (it) {
      if (!it || !it.autoRenew) return;
      if (it.status === 'Free Tier' || it.status === 'Paused' || it.status === 'Cancelled') return;
      var activeAmt = it.billingCycle === 'yearly' ? Number(it.yearlyAmount || 0) : Number(it.monthlyAmount || 0);
      if (activeAmt <= 0) return;
      if (!it.nextDueDate || !/^\d{4}-\d{2}-\d{2}$/.test(it.nextDueDate)) return;
      var guard = 0;
      var itemChanged = false;
      it.paymentHistory = Array.isArray(it.paymentHistory) ? it.paymentHistory : [];
      while (it.nextDueDate < todayKey && guard < 24) {
        var oldDue = it.nextDueDate;
        it.paymentHistory.unshift({
          paidAt: new Date(nowMs()).toISOString(),
          paidDate: oldDue,
          dueDate: oldDue,
          cycle: it.billingCycle,
          method: it.paymentMethod,
          mode: 'auto-renew'
        });
        if (it.paymentHistory.length > 24) it.paymentHistory.length = 24;
        it.lastPaidDate = oldDue;
        it.lastPaidMode = 'auto-renew';
        it.nextDueDate = advanceOpexDueDate(oldDue, it.billingCycle, it.billingDay);
        if (Array.isArray(s.notifications)) {
          s.notifications.forEach(function (n) {
            if (n && typeof n.dedupeKey === 'string' && n.dedupeKey.indexOf('::' + it.id + '::' + oldDue) !== -1) {
              n.read = true;
            }
          });
        }
        itemChanged = true;
        guard++;
      }
      if (itemChanged) {
        it.updatedAt = new Date(nowMs()).toISOString();
        advanced.push({ id: it.id, name: it.name, nextDueDate: it.nextDueDate });
      }
    });
    return advanced;
  }

  function markOpexPaid(id) {
    if (!isManagerOrUp() && !hasPermission('view_billables')) {
      return { ok: false, error: 'Permission denied: Manager or Finance access required.' };
    }
    var s = getState();
    var rec = (s.opexSubscriptions || []).find(function (x) { return x && x.id === id; });
    if (!rec) return { ok: false, error: 'Payable not found.' };
    var tz = s.selectedTimezone || 'Asia/Manila';
    var todayKey = (Solari.Time && Solari.Time.getDateKeyInZone)
      ? Solari.Time.getDateKeyInZone(nowMs(), tz)
      : new Date(nowMs()).toISOString().slice(0, 10);
    var oldDue = (rec.nextDueDate && /^\d{4}-\d{2}-\d{2}$/.test(rec.nextDueDate)) ? rec.nextDueDate : todayKey;
    var nextDue = advanceOpexDueDate(oldDue, rec.billingCycle, rec.billingDay);
    rec.paymentHistory = Array.isArray(rec.paymentHistory) ? rec.paymentHistory : [];
    rec.paymentHistory.unshift({
      paidAt: new Date(nowMs()).toISOString(),
      paidDate: todayKey,
      dueDate: oldDue,
      cycle: rec.billingCycle,
      method: rec.paymentMethod,
      mode: 'manual'
    });
    if (rec.paymentHistory.length > 24) rec.paymentHistory.length = 24;
    rec.lastPaidDate = todayKey;
    rec.lastPaidMode = 'manual';
    rec.nextDueDate = nextDue;
    rec.updatedAt = new Date(nowMs()).toISOString();
    if (Array.isArray(s.notifications)) {
      s.notifications.forEach(function (n) {
        if (n && typeof n.dedupeKey === 'string' && n.dedupeKey.indexOf('::' + rec.id + '::' + oldDue) !== -1) {
          n.read = true;
        }
      });
    }
    var actor = getActiveEmployee();
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: actor ? actor.id : '',
      action: 'OpEx Payable Marked Paid',
      detail: rec.name + ' paid on ' + todayKey + ' (next due: ' + nextDue + ')',
      actor: actor ? actor.name : 'Manager',
      at: nowMs()
    });
    localStateMutationSeq++;
    markFullSyncDirty();
    emitAction('markOpexPaid', rec.name + ' → ' + nextDue);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: rec };
  }

  function deleteOpexSubscription(id) {
    if (!isManagerOrUp() && !hasPermission('view_billables')) {
      return { ok: false, error: 'Permission denied: Manager or Finance access required.' };
    }
    var s = getState();
    var target = (s.opexSubscriptions || []).find(function (x) { return x && x.id === id; });
    if (!target) return { ok: false, error: 'Subscription not found.' };
    s.opexSubscriptions = (s.opexSubscriptions || []).filter(function (x) { return x && x.id !== id; });
    s.deletedOpexIds = Array.isArray(s.deletedOpexIds) ? s.deletedOpexIds : [];
    if (s.deletedOpexIds.indexOf(id) === -1) s.deletedOpexIds.push(id);
    s.opexSeeded = true;
    localStateMutationSeq++;
    markFullSyncDirty();
    emitAction('deleteOpexSubscription', target.name);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true };
  }

  function getAllHolidaysMap(year) {
    var y = Number(year) || new Date(nowMs()).getUTCFullYear();
    var map = Solari.Time.getUsHolidaysMap
      ? Object.assign({}, Solari.Time.getUsHolidaysMap(y - 1), Solari.Time.getUsHolidaysMap(y), Solari.Time.getUsHolidaysMap(y + 1))
      : {};
    var s = getState();
    (s.customHolidays || []).forEach(function (h) {
      if (h && h.dateKey && h.name) {
        map[h.dateKey] = h.name + (h.type && h.type !== 'US Holiday' ? (' (' + h.type + ')') : '');
      }
    });
    return map;
  }

  function getHolidayForDate(dateKey) {
    if (!dateKey) return null;
    var y = Number(String(dateKey).slice(0, 4)) || new Date(nowMs()).getUTCFullYear();
    var s = getState();
    var custom = (s.customHolidays || []).find(function (h) { return h && h.dateKey === dateKey; });
    if (custom) return { dateKey: dateKey, name: custom.name, type: custom.type || 'Company Holiday', isCustom: true, id: custom.id };
    var usMap = Solari.Time.getUsHolidaysMap ? Solari.Time.getUsHolidaysMap(y) : {};
    if (usMap[dateKey]) return { dateKey: dateKey, name: usMap[dateKey], type: 'US Holiday', isCustom: false };
    return null;
  }

  function addCustomHoliday(payload) {
    if (!isManagerOrUp()) {
      return { ok: false, error: 'Only Managers and up can record holidays.' };
    }
    var dateKey = String((payload && payload.dateKey) || '').trim();
    var name = String((payload && payload.name) || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !name) {
      return { ok: false, error: 'Valid YYYY-MM-DD date and holiday name are required.' };
    }
    var s = getState();
    s.customHolidays = s.customHolidays || [];
    var existing = s.customHolidays.find(function (h) { return h && h.dateKey === dateKey; });
    var actor = getActiveEmployee();
    if (existing) {
      existing.name = name;
      existing.type = String((payload && payload.type) || existing.type || 'Company Holiday');
      existing.updatedAt = nowMs();
      emitAction('updateHoliday', dateKey + ' · ' + name);
      notifyListeners();
      if (isCloudSyncEnabled()) pushStateToCloud();
      return { ok: true, holiday: existing };
    }
    var item = {
      id: uid('hol'),
      dateKey: dateKey,
      name: name,
      type: String((payload && payload.type) || 'Company Holiday'),
      addedBy: actor ? actor.name : 'Manager',
      createdAt: nowMs()
    };
    s.customHolidays.push(item);
    s.customHolidays.sort(function (a, b) { return String(a.dateKey).localeCompare(String(b.dateKey)); });
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: actor ? actor.id : '',
      action: 'Holiday Recorded (Schedule Blocked)',
      detail: dateKey + ' — ' + name + ' (' + item.type + ')',
      actor: actor ? actor.name : 'Manager',
      at: nowMs()
    });
    emitAction('addHoliday', dateKey + ' · ' + name);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, holiday: item };
  }

  function deleteCustomHoliday(holidayId) {
    if (!isManagerOrUp()) {
      return { ok: false, error: 'Only Managers and up can remove holidays.' };
    }
    var s = getState();
    s.customHolidays = s.customHolidays || [];
    var idx = s.customHolidays.findIndex(function (h) { return h && h.id === holidayId; });
    if (idx === -1) return { ok: false, error: 'Holiday record not found.' };
    var removed = s.customHolidays.splice(idx, 1)[0];
    s.deletedHolidayIds = s.deletedHolidayIds || [];
    if (removed && removed.id && s.deletedHolidayIds.indexOf(removed.id) === -1) {
      s.deletedHolidayIds.push(removed.id);
    }
    emitAction('deleteHoliday', removed ? removed.dateKey : holidayId);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true };
  }

  function addScheduleShift(payload) {
    var hol = getHolidayForDate(payload && payload.dateKey);
    var allowHol = Boolean(payload && (payload.allowHoliday || payload.holidayExempt)) && isSupervisorOrUp();
    if (hol && !allowHol) {
      return {
        ok: false,
        blockedByHoliday: true,
        holiday: hol,
        error: 'Schedule blocked: ' + payload.dateKey + ' is a recorded holiday (' + hol.name + ').'
      };
    }
    var s = getState();
    s.schedules = s.schedules || [];
    var item = {
      id: uid('sch'),
      employeeId: payload.employeeId,
      dateKey: payload.dateKey,
      start: payload.flexible ? 'Flex' : (payload.start || '09:00'),
      end: payload.flexible ? (payload.targetHours + 'h') : (payload.end || '18:00'),
      flexible: !!payload.flexible,
      targetHours: Number(payload.targetHours) || 8,
      targetUnit: payload.targetUnit || 'hrs/day',
      mode: payload.mode || 'daily',
      timezone: payload.timezone || 'General',
      workflow: payload.workflow || 'iPermit · Permit Application',
      kind: payload.kind || 'Shift',
      holidayExempt: Boolean(hol && allowHol),
      holidayName: (hol && allowHol) ? hol.name : ''
    };
    s.schedules.unshift(item);
    emitAction('addSchedule', item.employeeId + ' (' + item.dateKey + (item.holidayExempt ? ' · Holiday Exempt' : '') + ')');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return item;
  }

  function addScheduleBatch(payload) {
    var mode = payload.mode || 'daily';
    var baseKey = payload.dateKey;
    var count = mode === 'daily' ? 1 : (mode === 'weekly' ? 5 : 20);
    var allowHol = Boolean(payload && (payload.allowHoliday || payload.holidayExempt)) && isSupervisorOrUp();
    var created = [];
    var blockedDates = [];
    var exemptedDates = [];
    var cursor = 0;
    var added = 0;
    while (added < count && cursor < 40) {
      var dk = Solari.Time.shiftDateKey(baseKey, cursor);
      cursor++;
      if (mode !== 'daily' && Solari.Time.isWeekendDateKey(dk)) continue;
      var hol = getHolidayForDate(dk);
      if (hol && !allowHol) {
        blockedDates.push({ dateKey: dk, name: hol.name });
        if (mode === 'daily') break;
        continue;
      }
      var s = getState();
      s.schedules = s.schedules || [];
      var item = {
        id: uid('sch'),
        employeeId: payload.employeeId,
        dateKey: dk,
        start: payload.flexible ? 'Flex' : (payload.start || '09:00'),
        end: payload.flexible ? (payload.targetHours + ' ' + (payload.targetUnit || 'hrs/day')) : (payload.end || '18:00'),
        flexible: !!payload.flexible,
        targetHours: Number(payload.targetHours) || (mode === 'weekly' ? 40 : 8),
        targetUnit: payload.targetUnit || (mode === 'weekly' ? 'hrs/week' : 'hrs/day'),
        mode: mode,
        timezone: payload.timezone || 'General',
        workflow: payload.workflow || 'iPermit · Permit Application',
        kind: payload.kind || 'Shift',
        holidayExempt: Boolean(hol && allowHol),
        holidayName: (hol && allowHol) ? hol.name : ''
      };
      if (hol && allowHol) {
        exemptedDates.push({ dateKey: dk, name: hol.name });
      }
      s.schedules.unshift(item);
      created.push(item);
      added++;
    }
    created.blockedHolidayDates = blockedDates;
    created.exemptedHolidayDates = exemptedDates;
    emitAction('addScheduleBatch', mode + ' · ' + created.length + ' shifts' + (exemptedDates.length ? (' · ' + exemptedDates.length + ' holiday exempt') : ''));
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return created;
  }

  function updateScheduleShift(scheduleId, patch) {
    if (!isManagerOrUp()) {
      return { ok: false, error: 'Only Managers and up can edit schedules.' };
    }
    var allowHol = Boolean(patch && (patch.allowHoliday || patch.holidayExempt)) && isSupervisorOrUp();
    var hol = null;
    if (patch && patch.dateKey) {
      hol = getHolidayForDate(patch.dateKey);
      if (hol && !allowHol) {
        return { ok: false, blockedByHoliday: true, holiday: hol, error: 'Schedule blocked: ' + patch.dateKey + ' is a recorded holiday (' + hol.name + ').' };
      }
    }
    var s = getState();
    var item = (s.schedules || []).find(function (sc) { return sc.id === scheduleId; });
    if (!item) return { ok: false, error: 'Schedule entry not found.' };
    if (patch.employeeId) item.employeeId = patch.employeeId;
    if (patch.dateKey) {
      item.dateKey = patch.dateKey;
      if (hol && allowHol) {
        item.holidayExempt = true;
        item.holidayName = hol.name;
      } else {
        item.holidayExempt = false;
        item.holidayName = '';
      }
    }
    if (typeof patch.flexible === 'boolean') item.flexible = patch.flexible;
    if (patch.targetHours !== undefined) item.targetHours = Number(patch.targetHours) || item.targetHours || 8;
    if (patch.targetUnit !== undefined) item.targetUnit = patch.targetUnit;
    if (patch.start !== undefined) item.start = item.flexible ? 'Flex' : (patch.start || '09:00');
    if (patch.end !== undefined) item.end = item.flexible ? (item.targetHours + ' ' + (item.targetUnit || 'hrs/day')) : (patch.end || '18:00');
    if (patch.timezone !== undefined) item.timezone = patch.timezone || 'General';
    if (patch.workflow !== undefined) item.workflow = patch.workflow;
    if (patch.kind !== undefined) item.kind = patch.kind;
    emitAction('updateSchedule', item.id + ' (' + item.dateKey + (item.holidayExempt ? ' · Holiday Exempt' : '') + ')');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, schedule: item };
  }

  function rescheduleShiftEntry(scheduleId, targetDateKey, targetEmpId, options) {
    if (!isSupervisorOrUp()) {
      return { ok: false, error: 'Only Supervisors and up can move scheduled shifts.' };
    }
    var allowHol = Boolean(options && options.allowHoliday && isSupervisorOrUp());
    var hol = getHolidayForDate(targetDateKey);
    if (hol && !allowHol) {
      return { ok: false, blockedByHoliday: true, holiday: hol, error: 'Schedule blocked: ' + targetDateKey + ' is a recorded holiday (' + hol.name + ').' };
    }
    var s = getState();
    var item = (s.schedules || []).find(function (sc) { return sc.id === scheduleId; });
    if (!item || !targetDateKey) return { ok: false, error: 'Schedule entry or target date missing.' };
    item.dateKey = targetDateKey;
    item.holidayExempt = Boolean(hol && allowHol);
    item.holidayName = (hol && allowHol) ? hol.name : '';
    if (targetEmpId) item.employeeId = targetEmpId;
    emitAction('rescheduleShift', item.id + ' -> ' + targetDateKey + (item.holidayExempt ? ' · Holiday Exempt' : ''));
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, schedule: item };
  }

  function copyPasteScheduleEntry(sourceScheduleId, targetDateKey, targetEmpId, options) {
    if (!isSupervisorOrUp()) {
      return { ok: false, error: 'Only Supervisors and up can paste scheduled shifts.' };
    }
    var allowHol = Boolean(options && options.allowHoliday && isSupervisorOrUp());
    var hol = getHolidayForDate(targetDateKey);
    if (hol && !allowHol) {
      return { ok: false, blockedByHoliday: true, holiday: hol, error: 'Schedule blocked: ' + targetDateKey + ' is a recorded holiday (' + hol.name + ').' };
    }
    var s = getState();
    var src = (s.schedules || []).find(function (sc) { return sc.id === sourceScheduleId; });
    if (!src || !targetDateKey) return { ok: false, error: 'Source schedule or target date missing.' };
    var clone = {
      id: uid('sch'),
      employeeId: targetEmpId || src.employeeId,
      dateKey: targetDateKey,
      start: src.start || '09:00',
      end: src.end || '18:00',
      flexible: !!src.flexible,
      targetHours: src.targetHours || 8,
      targetUnit: src.targetUnit || 'hrs/day',
      mode: src.mode || 'daily',
      timezone: src.timezone || 'General',
      workflow: src.workflow || 'iPermit · Permit Application',
      kind: src.kind || 'Shift',
      holidayExempt: Boolean(hol && allowHol),
      holidayName: (hol && allowHol) ? hol.name : ''
    };
    s.schedules = s.schedules || [];
    s.schedules.unshift(clone);
    emitAction('pasteSchedule', clone.employeeId + ' (' + targetDateKey + ')');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, schedule: clone };
  }

  function updateEmployeeOverview(empId, payload) {
    var s = getState();
    var emp = s.employees.find(function (e) { return e.id === empId; });
    if (!emp) return null;
    var canEditIdentity = isManagerOrUp() || hasPermission('edit_employees') || hasPermission('manage_all_roles');
    if (canEditIdentity) {
      if (payload.firstName !== undefined) emp.firstName = String(payload.firstName || '').trim() || emp.firstName;
      if (payload.lastName !== undefined) emp.lastName = String(payload.lastName || '').trim() || emp.lastName;
      if (payload.firstName !== undefined || payload.lastName !== undefined) {
        emp.name = (emp.firstName + ' ' + emp.lastName).trim();
        emp.initials = ((emp.firstName[0] || '') + (emp.lastName[0] || '')).toUpperCase() || emp.initials;
      }
      if (payload.email !== undefined && String(payload.email).trim()) emp.email = String(payload.email).trim();
      if (payload.location !== undefined) emp.location = String(payload.location || '').trim();
      if (payload.country !== undefined) emp.country = String(payload.country || '').trim();
      if (payload.department !== undefined) emp.department = String(payload.department || '').trim();
      if (payload.role !== undefined && String(payload.role).trim()) emp.role = String(payload.role).trim();
      if (payload.approvalCadence !== undefined && payload.approvalCadence) emp.approvalCadence = payload.approvalCadence;
    }
    if (payload.employeeId !== undefined && (hasPermission('manage_all_roles') || isManagerOrUp())) {
      var cleanId = String(payload.employeeId || '').trim();
      if (cleanId) emp.employeeId = cleanId;
    }
    if (payload.manager !== undefined) emp.manager = String(payload.manager || '—').trim();
    if (payload.assignedClient !== undefined) emp.assignedClient = String(payload.assignedClient || getDefaultClientName()).trim();
    if (payload.wiseAccount !== undefined) emp.wiseAccount = String(payload.wiseAccount || '').trim();
    if (payload.wiseAccountHolder !== undefined) emp.wiseAccountHolder = String(payload.wiseAccountHolder || '').trim();
    if (payload.wisePayoutMode !== undefined) emp.wisePayoutMode = String(payload.wisePayoutMode || '').trim();
    if (payload.wiseEmail !== undefined) emp.wiseEmail = String(payload.wiseEmail || '').trim();
    if (payload.wiseTargetCurrency !== undefined) emp.wiseTargetCurrency = String(payload.wiseTargetCurrency || 'PHP').toUpperCase() === 'USD' ? 'USD' : 'PHP';
    if (payload.wiseBankCode !== undefined) emp.wiseBankCode = String(payload.wiseBankCode || '').trim();
    if (payload.wiseAccountNumber !== undefined) emp.wiseAccountNumber = String(payload.wiseAccountNumber || '').trim();
    if (payload.wiseRecipientId !== undefined) emp.wiseRecipientId = String(payload.wiseRecipientId || '').trim();
    if (payload.wiseRecipientStatus !== undefined) emp.wiseRecipientStatus = String(payload.wiseRecipientStatus || '').trim();
    if (payload.wiseVerifiedAt !== undefined) emp.wiseVerifiedAt = payload.wiseVerifiedAt;
    if (payload.phone !== undefined) {
      var cleanPhone = String(payload.phone || '').trim();
      emp.phone = cleanPhone;
      emp.activePhone = cleanPhone;
    }
    if (payload.address !== undefined) emp.address = String(payload.address || '').trim();
    if (payload.backupIspNote !== undefined) emp.backupIspNote = String(payload.backupIspNote || '').trim();
    if (payload.emergencyContact !== undefined) emp.emergencyContact = String(payload.emergencyContact || '').trim();
    if (Array.isArray(payload.assignedWorkflows)) emp.assignedWorkflows = payload.assignedWorkflows.slice();
    if (Array.isArray(payload.requirementAttachments)) emp.requirementAttachments = payload.requirementAttachments.slice();
    markFullSyncDirty();
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: emp.id,
      action: 'Overview & Identity Updated',
      detail: emp.name + ' (' + emp.employeeId + ') · Client: ' + emp.assignedClient + ' (' + emp.assignedWorkflows.length + ' workflows)',
      actor: getActiveEmployee().name,
      at: nowMs()
    });
    emitAction('updateOverview', emp.name + ' (' + emp.employeeId + ')');
    notifyListeners();
    return emp;
  }

  function updateEmployeeCompensation(empId, payload) {
    var s = getState();
    var emp = s.employees.find(function (e) { return e.id === empId; });
    if (!emp) return null;
    if (payload.monthlyCompensation !== undefined) {
      emp.monthlyCompensation = Math.max(0, Number(payload.monthlyCompensation) || 0);
    }
    if (payload.internetStipendAmount !== undefined && payload.internetStipendAmount !== '' && !isNaN(Number(payload.internetStipendAmount))) {
      emp.internetStipendAmount = Math.max(0, Number(payload.internetStipendAmount) || 0);
    }
    if (payload.billingCyclesWorked !== undefined && !isNaN(Number(payload.billingCyclesWorked)) && isManagerOrUp()) {
      var nextCyc = Math.max(0, Number(payload.billingCyclesWorked));
      var autoCyc = (Solari.Time && typeof Solari.Time.computeCompletedBillingCycles === 'function')
        ? Solari.Time.computeCompletedBillingCycles(emp.activeStartDate || emp.hireDate || '', nowMs(), s.selectedTimezone)
        : 0;
      emp.billingCyclesWorked = nextCyc;
      emp.billingCyclesManual = nextCyc !== autoCyc;
    }
    emp.payType = 'Salary';
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: emp.id,
      action: 'Salary & Time-Off Accrual Updated',
      detail: 'Pay Type: Salary · Monthly Salary: ₱' + Number(emp.monthlyCompensation || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' · Internet Stipend: ₱' + Number(emp.internetStipendAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      actor: getActiveEmployee().name,
      at: nowMs()
    });
    emitAction('updateComp', emp.name);
    notifyListeners();
    return emp;
  }

  function addBillingCycleCredit(empId) {
    var s = getState();
    var emp = s.employees.find(function (e) { return e.id === empId; });
    if (!emp) return null;
    var curBal = Solari.Time.computePtoBalance(emp, s.ptoRequests);
    emp.billingCyclesWorked = (curBal.cyclesWorked || 0) + 1;
    emp.billingCyclesManual = true;
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: emp.id,
      action: 'Billing Cycle Credited',
      detail: 'Completed cycle #' + emp.billingCyclesWorked + ' (+3h PTO up to 56h cap, +1.5h SL up to 40h cap)',
      actor: getActiveEmployee().name,
      at: nowMs()
    });
    emitAction('addBillingCycle', emp.name);
    notifyListeners();
    return emp;
  }

  function updateEmployeeLifecycle(empId, payload) {
    var s = getState();
    var emp = s.employees.find(function (e) { return e.id === empId; });
    if (!emp) return null;
    var nextStatus = payload.status || emp.status;
    if ((nextStatus === 'Hired' || nextStatus === 'Active') && (!emp.idAutoAssigned || String(emp.employeeId).indexOf('EMP-') !== 0)) {
      emp.employeeId = generateNextEmployeeId();
      emp.idAutoAssigned = true;
    }
    emp.status = nextStatus === 'Hired' ? 'Active' : nextStatus;
    if (payload.hireDate !== undefined) emp.hireDate = payload.hireDate;
    if (payload.trainingStartDate !== undefined) emp.trainingStartDate = payload.trainingStartDate;
    if (payload.activeStartDate !== undefined) emp.activeStartDate = payload.activeStartDate;
    if (payload.resignationDate !== undefined) emp.resignationDate = payload.resignationDate;
    if (payload.resignationReason !== undefined) emp.resignationReason = payload.resignationReason;
    if (payload.suspensionStart !== undefined) emp.suspensionStart = payload.suspensionStart;
    if (payload.suspensionEnd !== undefined) emp.suspensionEnd = payload.suspensionEnd;
    if (payload.suspensionReason !== undefined) emp.suspensionReason = payload.suspensionReason;
    if (payload.terminationDate !== undefined) emp.terminationDate = payload.terminationDate;
    if (payload.terminationReason !== undefined) emp.terminationReason = payload.terminationReason;
    if (emp.status === 'Terminated' || emp.status === 'Resigned') {
      emp.erpAccessSuspended = true;
    } else if (emp.status === 'Active' && !emp.offboarding?.confirmed) {
      emp.erpAccessSuspended = false;
    }
    emp.updatedAt = nowMs();

    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: emp.id,
      action: 'Lifecycle Status -> ' + emp.status,
      detail: emp.status === 'Suspended'
        ? (emp.suspensionReason || 'Suspended')
        : (emp.status === 'Resigned'
            ? (emp.resignationReason || ('Resignation Date: ' + (emp.resignationDate || 'Recorded')))
            : (emp.status === 'Terminated' ? (emp.terminationReason || 'Terminated') : ('Active Start: ' + emp.activeStartDate))),
      actor: getActiveEmployee().name,
      at: nowMs()
    });
    emitAction('updateLifecycle', emp.name + ' -> ' + emp.status);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return emp;
  }

  function getOffboardingConfig(clientName) {
    var s = getState();
    var cName = String(clientName || 'iPermit').trim() || 'iPermit';
    var byClient = (s.integrations && s.integrations.offboardingConfig && s.integrations.offboardingConfig.byClient) || {};
    var foundKey = Object.keys(byClient).find(function (k) { return k.toLowerCase() === cName.toLowerCase(); });
    if (foundKey && byClient[foundKey]) {
      return Object.assign({}, byClient[foundKey], {
        recipients: (byClient[foundKey].recipients || []).slice(),
        ccEmails: (byClient[foundKey].ccEmails || []).slice(),
        accounts: (byClient[foundKey].accounts || []).slice()
      });
    }
    return {
      clientName: cName,
      enabled: true,
      senderEmail: 'jp@solaristaffing.com',
      recipients: cName.toLowerCase() === 'ipermit' ? ['jjacoby@ipermitusa.com', 'kjacoby@ipermitusa.com', 'jgallego@ipermitusa.com'] : ['jp@solaristaffing.com'],
      ccEmails: ['jp@solaristaffing.com', 'jmansueto@solaristaffing.com', 'daryl@solaristaffing.com'],
      webhookUrl: '',
      accounts: cName.toLowerCase() === 'ipermit'
        ? ['OneArxcis Portal', 'Microsoft (Outlook and Teams)', 'iPermit Pro', 'Zoho', 'Ring Central']
        : ['Microsoft (Outlook and Teams)', 'Client Portal / CRM', 'VPN / Remote Desktop']
    };
  }

  function setOffboardingConfig(clientName, patch) {
    var s = getState();
    var cName = String(clientName || 'iPermit').trim() || 'iPermit';
    s.integrations = s.integrations || {};
    s.integrations.offboardingConfig = s.integrations.offboardingConfig || { byClient: {} };
    s.integrations.offboardingConfig.byClient = s.integrations.offboardingConfig.byClient || {};
    var prev = getOffboardingConfig(cName);
    var p = patch || {};
    var parseEmails = function (raw, fallback) {
      if (raw === undefined) return fallback;
      var parsed = normalizeEodRecipients(raw);
      return parsed.valid;
    };
    var nextAccounts = prev.accounts;
    if (p.accounts !== undefined) {
      nextAccounts = Array.isArray(p.accounts)
        ? p.accounts.map(function (a) { return String(a || '').trim(); }).filter(Boolean)
        : String(p.accounts || '').split(/[\n,;]+/).map(function (a) { return a.trim(); }).filter(Boolean);
    }
    var nextCfg = {
      clientName: cName,
      enabled: p.enabled !== undefined ? Boolean(p.enabled) : prev.enabled,
      senderEmail: p.senderEmail !== undefined ? (String(p.senderEmail || 'jp@solaristaffing.com').trim() || 'jp@solaristaffing.com') : prev.senderEmail,
      recipients: parseEmails(p.recipients, prev.recipients),
      ccEmails: parseEmails(p.ccEmails, prev.ccEmails),
      webhookUrl: p.webhookUrl !== undefined ? String(p.webhookUrl || '').trim() : prev.webhookUrl,
      accounts: nextAccounts
    };
    s.integrations.offboardingConfig.byClient[cName] = nextCfg;
    emitAction('setOffboardingConfig', cName + ' (' + nextCfg.recipients.length + ' recipient(s))');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return nextCfg;
  }

  function buildOffboardingEmailPayload(emp, opts) {
    var o = opts || {};
    var clientName = String(o.clientName || (emp && emp.assignedClient && emp.assignedClient !== 'All' ? emp.assignedClient : 'iPermit')).trim() || 'iPermit';
    var cfg = getOffboardingConfig(clientName);
    var agentName = String((emp && emp.name) || o.agentName || 'Agent').trim();
    var empCode = String((emp && emp.employeeId) || '').trim();
    var userLine = empCode ? (agentName + ', ' + empCode) : agentName;
    var agentEmail = String(o.clientEmail || (emp && (emp.clientEmail || emp.email)) || '').trim();
    var wfLabel = String(o.workflowLabel || '').trim();
    if (!wfLabel && emp) {
      var wfs = Array.isArray(emp.assignedWorkflows) ? emp.assignedWorkflows : [];
      var wfNames = wfs.map(function (id) {
        var pr = getProjectById ? getProjectById(id) : null;
        return (pr && pr.name) || id;
      }).filter(Boolean);
      wfLabel = wfNames.join(', ') || emp.role || 'Operations';
    }
    var nowPt = Solari.Time.getDateKeyInZone(nowMs(), 'America/Los_Angeles');
    var ptParts = nowPt.split('-');
    var defaultReported = ptParts.length === 3 ? (Number(ptParts[1]) + '/' + Number(ptParts[2]) + ' PST') : (nowPt + ' PST');
    var reportedStr = String(o.reported || defaultReported).trim();
    var effectiveDate = String(o.effectiveDate || (emp && (emp.resignationDate || emp.terminationDate)) || nowPt).trim();
    var reason = String(o.reason || 'Resignation').trim();
    var pronoun = String(o.pronoun || 'their').trim().toLowerCase();
    if (['her', 'his', 'their'].indexOf(pronoun) === -1) pronoun = 'their';
    var urgency = String(o.urgency || 'Immediate').trim();
    var handover = String(o.handoverContact || (emp && emp.manager) || 'Johnle Mansueto (jmansueto@solaristaffing.com)').trim();
    var extraNotes = String(o.extraNotes || '').trim();
    var accounts = Array.isArray(o.accounts) && o.accounts.length ? o.accounts : (cfg.accounts || []);

    var plainLines = [
      'Hi ' + clientName + ' Team,',
      '',
      'Please see the offboarding and access suspension notice below:',
      '',
      'User: ' + userLine,
      'Email: ' + (agentEmail || 'N/A'),
      'Workflow: ' + (wfLabel || 'Operations'),
      'Reported: ' + reportedStr,
      'Effective / Last Working Day: ' + effectiveDate,
      'Offboarding Reason: ' + reason,
      'Access Suspension Priority: ' + urgency,
      'Supervisor / Handover Contact: ' + handover,
      '',
      'Accounts and Logins:',
      'Please suspend ' + pronoun + ' access to the following:'
    ];
    accounts.forEach(function (acc) {
      plainLines.push('- ' + acc);
    });
    if (extraNotes) {
      plainLines.push('');
      plainLines.push('Additional Notes / Data Handover:');
      plainLines.push(extraNotes);
    }
    plainLines.push('');
    plainLines.push('Please reply once all accounts above have been suspended/disabled. Thank you.');
    plainLines.push('');
    plainLines.push('Best regards,');
    plainLines.push('Solari Staffing HR & Operations');

    var escH = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var acctListHtml = accounts.map(function (a) {
      return '<li style="margin:4px 0;color:#0f172a;font-weight:600;">' + escH(a) + '</li>';
    }).join('');
    var htmlBody =
      '<div style="font-family:\'Segoe UI\',Inter,Arial,sans-serif;max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;">' +
        '<div style="background:linear-gradient(135deg,#7f1d1d 0%,#b91c1c 100%);color:#ffffff;padding:18px 22px;">' +
          '<div style="font-size:10px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#fecaca;">SOLARI STAFFING &bull; OFFBOARDING &amp; ACCESS SUSPENSION</div>' +
          '<div style="font-size:19px;font-weight:800;margin-top:4px;">Account Suspension Request &mdash; ' + escH(agentName) + '</div>' +
        '</div>' +
        '<div style="padding:20px 22px;color:#0f172a;font-size:13px;line-height:1.55;">' +
          '<p style="margin:0 0 14px;">Hi <strong>' + escH(clientName) + ' Team</strong>, please suspend access for the following team member:</p>' +
          '<table style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:16px;">' +
            '<tr><td style="padding:7px 12px;font-weight:700;color:#475569;width:36%;border-bottom:1px solid #e2e8f0;">User</td><td style="padding:7px 12px;font-weight:800;border-bottom:1px solid #e2e8f0;">' + escH(userLine) + '</td></tr>' +
            '<tr><td style="padding:7px 12px;font-weight:700;color:#475569;border-bottom:1px solid #e2e8f0;">Email</td><td style="padding:7px 12px;font-weight:700;color:#1d4ed8;border-bottom:1px solid #e2e8f0;">' + escH(agentEmail || 'N/A') + '</td></tr>' +
            '<tr><td style="padding:7px 12px;font-weight:700;color:#475569;border-bottom:1px solid #e2e8f0;">Workflow</td><td style="padding:7px 12px;border-bottom:1px solid #e2e8f0;">' + escH(wfLabel || 'Operations') + '</td></tr>' +
            '<tr><td style="padding:7px 12px;font-weight:700;color:#475569;border-bottom:1px solid #e2e8f0;">Reported</td><td style="padding:7px 12px;border-bottom:1px solid #e2e8f0;">' + escH(reportedStr) + '</td></tr>' +
            '<tr><td style="padding:7px 12px;font-weight:700;color:#475569;border-bottom:1px solid #e2e8f0;">Effective Date</td><td style="padding:7px 12px;border-bottom:1px solid #e2e8f0;">' + escH(effectiveDate) + '</td></tr>' +
            '<tr><td style="padding:7px 12px;font-weight:700;color:#475569;border-bottom:1px solid #e2e8f0;">Offboarding Reason</td><td style="padding:7px 12px;font-weight:700;color:#b91c1c;border-bottom:1px solid #e2e8f0;">' + escH(reason) + '</td></tr>' +
            '<tr><td style="padding:7px 12px;font-weight:700;color:#475569;border-bottom:1px solid #e2e8f0;">Priority</td><td style="padding:7px 12px;border-bottom:1px solid #e2e8f0;">' + escH(urgency) + '</td></tr>' +
            '<tr><td style="padding:7px 12px;font-weight:700;color:#475569;">Supervisor / Handover</td><td style="padding:7px 12px;">' + escH(handover) + '</td></tr>' +
          '</table>' +
          '<div style="background:#fef2f2;border:1px solid #fecaca;border-left:4px solid #dc2626;border-radius:8px;padding:12px 14px;margin-bottom:14px;">' +
            '<div style="font-weight:800;color:#991b1b;margin-bottom:6px;">Accounts and Logins</div>' +
            '<div style="margin-bottom:6px;color:#7f1d1d;">Please suspend ' + escH(pronoun) + ' access to the following:</div>' +
            '<ul style="margin:0;padding-left:20px;">' + (acctListHtml || '<li>All client portals and accounts</li>') + '</ul>' +
          '</div>' +
          (extraNotes ? '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px 14px;margin-bottom:14px;"><strong>Additional Notes / Handover:</strong><br/>' + escH(extraNotes).replace(/\n/g, '<br/>') + '</div>' : '') +
          '<p style="margin:0;color:#475569;font-size:12px;">Please reply to confirm once all listed accounts have been suspended/disabled. All Solari ERP &amp; internal accesses are being deactivated in parallel.</p>' +
        '</div>' +
      '</div>';

    var recipients = Array.isArray(o.recipients) && o.recipients.length ? o.recipients : cfg.recipients;
    var ccEmails = Array.isArray(o.ccEmails) ? o.ccEmails : cfg.ccEmails;
    var subject = 'Offboarding & Access Suspension Request — ' + userLine + ' (' + wfLabel + ')';
    return {
      clientName: clientName,
      senderEmail: cfg.senderEmail || 'jp@solaristaffing.com',
      recipients: recipients,
      ccEmails: ccEmails,
      webhookUrl: cfg.webhookUrl || '',
      subject: subject,
      plainText: plainLines.join('\n'),
      htmlBody: htmlBody,
      meta: {
        userLine: userLine,
        clientEmail: agentEmail,
        workflowLabel: wfLabel,
        reported: reportedStr,
        effectiveDate: effectiveDate,
        reason: reason,
        pronoun: pronoun,
        urgency: urgency,
        handoverContact: handover,
        accounts: accounts,
        extraNotes: extraNotes
      }
    };
  }

  function sendOffboardingEmail(empId, opts) {
    var s = getState();
    var emp = (s.employees || []).find(function (e) { return e && e.id === empId; });
    if (!emp) return Promise.resolve({ ok: false, error: 'Employee not found.' });
    var built = buildOffboardingEmailPayload(emp, opts);
    var recips = normalizeEodRecipients(built.recipients).valid;
    var ccs = normalizeEodRecipients(built.ccEmails).valid;
    if (!recips.length) {
      return Promise.resolve({ ok: false, error: 'Please configure at least 1 valid client recipient email first.' });
    }
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, error: 'Cloud Worker email delivery requires live hosted login.' });
    }
    var invHook = String((s.integrations && s.integrations.eodReportConfig && s.integrations.eodReportConfig.eodEmailWebhookUrl) || '').trim();
    var body = {
      employeeId: emp.id,
      clientName: built.clientName,
      senderEmail: built.senderEmail,
      recipients: recips,
      ccEmails: ccs,
      webhookUrl: built.webhookUrl || invHook,
      subject: built.subject,
      plainText: built.plainText,
      htmlBody: built.htmlBody
    };
    return callBackendApi('/api/hr/send-offboarding-email', 'POST', body).then(function (res) {
      if (res && res.ok) {
        emp.offboarding = emp.offboarding || {};
        emp.offboarding.emailLogs = emp.offboarding.emailLogs || [];
        emp.offboarding.emailLogs.unshift({
          id: uid('offb'),
          sentAt: nowMs(),
          sentBy: (getActiveEmployee() && getActiveEmployee().name) || 'HR',
          recipients: res.recipients || recips,
          ccEmails: ccs,
          subject: built.subject,
          provider: res.provider || 'worker',
          accounts: built.meta.accounts
        });
        emp.offboarding.emailLogs = emp.offboarding.emailLogs.slice(0, 20);
        emp.offboarding.lastEmailSentAt = nowMs();
        if (built.meta.clientEmail) emp.clientEmail = built.meta.clientEmail;
        emp.updatedAt = nowMs();
        emitAction('sendOffboardingEmail', emp.name + ' -> ' + recips.join(', '));
        notifyListeners();
        if (isCloudSyncEnabled()) pushStateToCloud();
      }
      return res;
    });
  }

  function confirmEmployeeOffboarding(empId, opts) {
    var s = getState();
    var emp = (s.employees || []).find(function (e) { return e && e.id === empId; });
    if (!emp) return Promise.resolve({ ok: false, error: 'Employee not found.' });
    var o = opts || {};
    var now = nowMs();
    var actor = (getActiveEmployee() && getActiveEmployee().name) || 'HR Admin';
    var reason = String(o.reason || 'Resignation').trim();
    var effDate = String(o.effectiveDate || Solari.Time.getDateKeyInZone(now, 'America/Los_Angeles')).trim();

    if (o.clientEmail) emp.clientEmail = String(o.clientEmail).trim();

    // Determine authoritative employment status from records + offboarding reason
    var nextStatus = 'Inactive';
    if (/resign/i.test(reason)) {
      nextStatus = 'Resigned';
      emp.resignationDate = emp.resignationDate || effDate;
      if (o.resignationReason || !emp.resignationReason) emp.resignationReason = o.resignationReason || reason;
    } else if (/terminat|awol|dismiss/i.test(reason)) {
      nextStatus = 'Terminated';
      emp.terminationDate = emp.terminationDate || effDate;
      if (o.terminationReason || !emp.terminationReason) emp.terminationReason = o.terminationReason || reason;
    } else if (emp.terminationDate) {
      nextStatus = 'Terminated';
    } else if (emp.resignationDate) {
      nextStatus = 'Resigned';
    }

    // 1. Suspend ALL ERP access & set final employment status
    emp.status = nextStatus;
    emp.erpAccessSuspended = true;
    emp.erpAccessSuspendedAt = now;
    emp.erpAccessSuspendedBy = actor;

    // 2. Archive user logs safely (preserve reporting/payroll integrity while marking user logs archived)
    var archivedWsCount = 0;
    (s.workspaceLogs || []).forEach(function (l) {
      if (l && l.employeeId === emp.id) {
        l.archivedUser = true;
        l.archivedAt = l.archivedAt || now;
        dirtyWorkspaceLogIds[l.id] = now;
        archivedWsCount++;
      }
    });
    var archivedShiftCount = (s.shifts || []).filter(function (sh) { return sh && sh.employeeId === emp.id; }).length;
    var archivedAuditCount = (s.auditTrail || []).filter(function (a) { return a && a.employeeId === emp.id; }).length;

    emp.logsArchived = true;
    emp.logsArchivedAt = now;
    emp.offboarding = Object.assign({}, emp.offboarding || {}, {
      confirmed: true,
      confirmedAt: now,
      confirmedBy: actor,
      reason: reason,
      effectiveDate: effDate,
      reported: String(o.reported || ''),
      clientName: String(o.clientName || emp.assignedClient || 'iPermit'),
      clientEmail: emp.clientEmail || emp.email || '',
      workflowLabel: String(o.workflowLabel || ''),
      clientAccountsSuspended: Array.isArray(o.accounts) ? o.accounts.slice() : [],
      internalChecklistCompleted: Array.isArray(o.internalChecklist) ? o.internalChecklist.slice() : [],
      archivedLogsSummary: {
        archivedAt: now,
        workspaceLogs: archivedWsCount,
        shifts: archivedShiftCount,
        auditEvents: archivedAuditCount
      }
    });
    emp.updatedAt = now;

    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: emp.id,
      action: 'Offboarding Confirmed · ERP Access Suspended',
      detail: emp.name + ' (' + (emp.employeeId || emp.id) + ') -> Status: ' + nextStatus + ' · Reason: ' + reason + ' · Archived logs (ws:' + archivedWsCount + ', shifts:' + archivedShiftCount + ', audit:' + archivedAuditCount + ')',
      actor: actor,
      at: now
    });

    emitAction('confirmOffboarding', emp.name + ' -> ' + nextStatus + ' (ERP Suspended + Logs Archived)');
    notifyListeners();

    // 3. Auto-revoke WireGuard VPN if active
    var tasks = [];
    if (emp.vpnClientId && typeof revokeEmployeeVpn === 'function' && isCloudSyncEnabled()) {
      tasks.push(revokeEmployeeVpn(emp.id).catch(function () { return null; }));
    }
    // 4. Send client auto-email if requested
    if (o.sendClientEmail) {
      tasks.push(sendOffboardingEmail(emp.id, o).catch(function (err) { return { ok: false, error: err && err.message }; }));
    }
    if (isCloudSyncEnabled()) {
      tasks.push(pushStateToCloud({ full: true }));
    }
    return Promise.all(tasks).then(function (results) {
      var emailRes = o.sendClientEmail ? results[emp.vpnClientId ? 1 : 0] : null;
      return {
        ok: true,
        employee: emp,
        status: nextStatus,
        archivedLogsSummary: emp.offboarding.archivedLogsSummary,
        emailResult: emailRes
      };
    });
  }

  function reactivateOffboardedEmployee(empId) {
    var s = getState();
    var emp = (s.employees || []).find(function (e) { return e && e.id === empId; });
    if (!emp) return { ok: false, error: 'Employee not found.' };
    var now = nowMs();
    emp.status = 'Active';
    emp.erpAccessSuspended = false;
    emp.logsArchived = false;
    if (emp.offboarding) emp.offboarding.confirmed = false;
    emp.updatedAt = now;
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: emp.id,
      action: 'Offboarding Reverted · ERP Access Restored',
      detail: emp.name + ' restored to Active status',
      actor: (getActiveEmployee() && getActiveEmployee().name) || 'Admin',
      at: now
    });
    emitAction('reactivateEmployee', emp.name);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud({ full: true });
    return { ok: true, employee: emp };
  }

  function deleteScheduleShift(scheduleId) {
    var s = getState();
    s.schedules = (s.schedules || []).filter(function (item) { return item.id !== scheduleId; });
    s.deletedScheduleIds = s.deletedScheduleIds || [];
    if (s.deletedScheduleIds.indexOf(scheduleId) === -1) s.deletedScheduleIds.push(scheduleId);
    if (pendingDeletedScheduleIds.indexOf(scheduleId) === -1) pendingDeletedScheduleIds.push(scheduleId);
    emitAction('deleteSchedule', scheduleId);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
  }

  function addCompensationRequest(payload) {
    var s = getState();
    s.compensationRequests = s.compensationRequests || [];
    var req = {
      id: uid('comp'),
      employeeId: payload.employeeId,
      currentRate: Number(payload.currentRate) || 0,
      requestedRate: Number(payload.requestedRate) || 0,
      effectiveDate: payload.effectiveDate,
      reason: (payload.reason || '').trim() || 'Compensation adjustment',
      status: 'Pending'
    };
    s.compensationRequests.unshift(req);
    notifyListeners();
    return req;
  }

  function updateCompensationStatus(compId, status) {
    var s = getState();
    var req = (s.compensationRequests || []).find(function (r) { return r.id === compId; });
    if (!req) return;
    req.status = status;
    if (status === 'Approved') {
      var emp = s.employees.find(function (e) { return e.id === req.employeeId; });
      if (emp) emp.hourlyRate = Number(req.requestedRate) || emp.hourlyRate;
    }
    notifyListeners();
  }

  function dispatchAnnouncementMentions(s, ann, excludePrevious) {
    var text = ((ann.title || '') + ' ' + (ann.body || '')).toLowerCase();
    var employees = s.employees || [];
    var matched = [];
    var prevIds = Array.isArray(excludePrevious) ? excludePrevious : [];
    var mentionAll = /(^|\s)@(all|everyone)\b/i.test(text);

    employees.forEach(function (emp) {
      if (!emp || emp.status === 'Terminated' || emp.status === 'Revoked') return;
      var full = String(emp.name || '').trim().toLowerCase();
      var first = String(emp.firstName || full.split(/\s+/)[0] || '').trim().toLowerCase();
      var emailPrefix = String(emp.email || '').split('@')[0].trim().toLowerCase();
      var isHit = mentionAll ||
        (full && text.indexOf('@' + full) !== -1) ||
        (first && first.length >= 2 && new RegExp('(^|[\\s,(])@' + first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(text)) ||
        (emailPrefix && emailPrefix.length >= 2 && text.indexOf('@' + emailPrefix) !== -1);
      if (isHit) {
        matched.push({ employeeId: emp.id, name: emp.name });
      }
    });

    ann.mentions = matched;
    s.notifications = s.notifications || [];
    var createdNotifs = [];
    var todayDk = Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone);
    matched.forEach(function (m) {
      if (prevIds.indexOf(m.employeeId) !== -1) return;
      var n = {
        id: uid('notif'),
        dedupeKey: 'ann-mention::' + ann.id + '::' + m.employeeId + '::' + nowMs(),
        announcementId: ann.id,
        employeeId: m.employeeId,
        employeeName: m.name,
        dateKey: todayDk,
        timeZone: s.selectedTimezone,
        title: 'Mentioned in Announcement: ' + ann.title,
        message: ann.author + ': ' + (ann.body || ann.title).slice(0, 160),
        channel: 'Announcement Mention',
        read: false,
        dispatchedAt: nowMs()
      };
      s.notifications.unshift(n);
      createdNotifs.push(n);
    });
    return createdNotifs;
  }

  function addAnnouncement(payload) {
    var s = getState();
    s.announcements = s.announcements || [];
    var rawCat = String(payload.category || 'General Announcement').trim() || 'General Announcement';
    if (rawCat.toLowerCase() === 'erp releases' && !isAdminOrCeo()) {
      rawCat = 'General Announcement';
    }
    var ann = {
      id: uid('ann'),
      pinned: !!payload.pinned,
      category: rawCat,
      title: (payload.title || '').trim(),
      body: (payload.body || '').trim(),
      author: payload.author || (getActiveEmployee().name + ' · ' + getPrimaryEffectiveRole()),
      dateKey: Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone),
      updatedAt: nowMs()
    };
    if (payload.type) ann.type = String(payload.type);
    if (payload.requisitionId) ann.requisitionId = String(payload.requisitionId);
    if (payload.jobMeta && typeof payload.jobMeta === 'object') ann.jobMeta = Object.assign({}, payload.jobMeta);
    if (!ann.title) return null;
    dispatchAnnouncementMentions(s, ann, []);
    s.announcements.unshift(ann);
    emitAction('addAnnouncement', ann.title);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return ann;
  }

  function updateAnnouncement(annId, payload) {
    var s = getState();
    var ann = (s.announcements || []).find(function (a) { return a.id === annId; });
    if (!ann) return null;
    if (ann.archived && !isAdminOrCeo()) return null;
    var prevMentionIds = (ann.mentions || []).map(function (m) { return m.employeeId; });
    if (payload.category !== undefined) {
      var updCat = String(payload.category || ann.category).trim() || ann.category;
      if (updCat.toLowerCase() === 'erp releases' && !isAdminOrCeo()) updCat = ann.category;
      ann.category = updCat;
    }
    if (payload.title !== undefined && String(payload.title).trim()) ann.title = String(payload.title).trim();
    if (payload.body !== undefined) ann.body = String(payload.body || '').trim();
    if (payload.pinned !== undefined) ann.pinned = !!payload.pinned;
    if (payload.type !== undefined) ann.type = payload.type;
    if (payload.requisitionId !== undefined) ann.requisitionId = payload.requisitionId;
    if (payload.jobMeta !== undefined) ann.jobMeta = payload.jobMeta;
    if (payload.archived !== undefined && isAdminOrCeo()) {
      ann.archived = !!payload.archived;
      if (ann.archived) {
        ann.manuallyArchived = true;
        delete ann.manuallyUnarchived;
        ann.pinned = false;
        if (!ann.archivedAt) ann.archivedAt = nowMs();
      } else {
        ann.manuallyUnarchived = true;
        delete ann.manuallyArchived;
        delete ann.archivedAt;
      }
    }
    ann.editedBy = getActiveEmployee().name;
    ann.updatedAt = nowMs();
    dispatchAnnouncementMentions(s, ann, prevMentionIds);
    emitAction('updateAnnouncement', ann.title);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return ann;
  }

  function deleteAnnouncement(annId) {
    var s = getState();
    var ann = (s.announcements || []).find(function (a) { return a && a.id === annId; });
    if (ann && ann.archived && !isAdminOrCeo()) return false;
    s.announcements = (s.announcements || []).filter(function (a) { return a.id !== annId; });
    s.deletedAnnouncementIds = s.deletedAnnouncementIds || [];
    if (s.deletedAnnouncementIds.indexOf(annId) === -1) s.deletedAnnouncementIds.push(annId);
    emitAction('deleteAnnouncement', annId);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return true;
  }

  function requestTimeclockModification(payload) {
    var s = getState();
    s.timeclockModifications = s.timeclockModifications || [];
    var emp = (s.employees || []).find(function (e) { return e.id === (payload.employeeId || getActiveEmployee().id); }) || getActiveEmployee();
    var sh = (s.shifts || []).find(function (item) { return item.id === payload.shiftId; }) || null;
    var req = {
      id: uid('tcmod'),
      shiftId: payload.shiftId || (sh ? sh.id : ''),
      employeeId: emp.id,
      employeeName: emp.name,
      dateKey: payload.dateKey || (sh ? Solari.Time.getDateKeyInZone(sh.clockInMs, s.selectedTimezone) : Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone)),
      requestedClockInMs: Number(payload.requestedClockInMs) || (sh ? sh.clockInMs : nowMs()),
      requestedClockOutMs: payload.requestedClockOutMs ? Number(payload.requestedClockOutMs) : (sh ? sh.clockOutMs : null),
      requestedUnpaidBreakMinutes: payload.requestedUnpaidBreakMinutes !== undefined ? Math.max(0, Number(payload.requestedUnpaidBreakMinutes) || 0) : 0,
      requestedProjectId: payload.requestedProjectId || ((sh && sh.segments && sh.segments[0]) ? sh.segments[0].projectId : ''),
      requestedBillable: payload.requestedBillable !== undefined ? !!payload.requestedBillable : true,
      reason: String(payload.reason || '').trim() || 'Timeclock correction requested',
      status: 'Pending',
      createdAt: nowMs()
    };
    if (isSolariManagementWorkflow(req.requestedProjectId)) req.requestedBillable = false;
    s.timeclockModifications.unshift(req);
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: emp.id,
      action: 'Timeclock Modification Requested',
      detail: emp.name + ' requested timecard edit for ' + req.dateKey + ' (' + req.reason + ')',
      actor: emp.name,
      at: nowMs()
    });
    emitAction('requestTimeclockModification', emp.name + ' (' + req.dateKey + ')');
    notifyListeners();
    return req;
  }

  function resolveTimeclockModification(modId, decision, note) {
    if (!isManagerOrUp()) {
      return { ok: false, error: 'Only Managers and up can approve or decline timeclock modification requests.' };
    }
    var s = getState();
    var req = (s.timeclockModifications || []).find(function (m) { return m.id === modId; });
    if (!req) return { ok: false, error: 'Modification request not found.' };
    var actor = getActiveEmployee();
    req.status = decision === 'Approved' ? 'Approved' : 'Declined';
    req.reviewedBy = actor ? actor.name : 'Manager';
    req.reviewedRole = getPrimaryEffectiveRole();
    req.reviewedAt = nowMs();
    req.reviewNote = String(note || '').trim();
    if (req.status === 'Approved' && req.shiftId) {
      updateShift(req.shiftId, {
        clockInMs: req.requestedClockInMs,
        clockOutMs: req.requestedClockOutMs,
        unpaidBreakMinutes: req.requestedUnpaidBreakMinutes,
        projectId: req.requestedProjectId || undefined,
        billable: req.requestedBillable,
        note: req.reason
      }, { approvedCorrection: true });
    } else {
      notifyListeners();
    }
    emitAction('resolveTimeclockModification', req.employeeName + ' -> ' + req.status);
    return { ok: true, request: req };
  }

  function submitPayrollDispute(payload) {
    var s = getState();
    s.payrollDisputes = s.payrollDisputes || [];
    var emp = (s.employees || []).find(function (e) { return e.id === (payload.employeeId || getActiveEmployee().id); }) || getActiveEmployee();
    var item = {
      id: uid('disp'),
      employeeId: emp.id,
      employeeName: emp.name,
      shiftId: payload.shiftId || '',
      dateKey: payload.dateKey || Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone),
      cutoffLabel: String(payload.cutoffLabel || Solari.Time.getCutoffPeriod(nowMs(), s.selectedTimezone).label),
      category: String(payload.category || 'Hours Discrepancy'),
      claimedHours: Number(payload.claimedHours) || 0,
      claimedAmountPhp: Number(payload.claimedAmountPhp) || 0,
      reason: String(payload.reason || '').trim() || 'Payroll dispute filed',
      attachmentName: String(payload.attachmentName || '').trim(),
      attachmentData: payload.attachmentData || '',
      status: 'Pending',
      createdAt: nowMs()
    };
    s.payrollDisputes.unshift(item);
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: emp.id,
      action: 'Payroll Dispute Submitted',
      detail: emp.name + ' · ' + item.category + ' (' + item.cutoffLabel + '): ' + item.reason,
      actor: emp.name,
      at: nowMs()
    });
    emitAction('submitPayrollDispute', emp.name + ' (' + item.category + ')');
    notifyListeners();
    return item;
  }

  function resolvePayrollDispute(disputeId, decision, opts) {
    if (!isManagerOrUp()) {
      return { ok: false, error: 'Only Managers and up can review and resolve payroll disputes.' };
    }
    var s = getState();
    var disp = (s.payrollDisputes || []).find(function (d) { return d.id === disputeId; });
    if (!disp) return { ok: false, error: 'Dispute record not found.' };
    var actor = getActiveEmployee();
    var options = opts || {};
    disp.status = decision === 'Approved' ? 'Approved' : 'Rejected';
    disp.reviewedBy = actor ? actor.name : 'Manager';
    disp.reviewedRole = getPrimaryEffectiveRole();
    disp.reviewedAt = nowMs();
    disp.approvedHours = options.approvedHours !== undefined ? Number(options.approvedHours) : disp.claimedHours;
    disp.approvedAmountPhp = options.approvedAmountPhp !== undefined ? Number(options.approvedAmountPhp) : disp.claimedAmountPhp;
    disp.resolutionNote = String(options.note || '').trim() || (disp.status === 'Approved' ? 'Dispute approved for payroll adjustment' : 'Dispute rejected after review');
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: disp.employeeId,
      action: 'Payroll Dispute ' + disp.status,
      detail: disp.employeeName + ' · ' + disp.category + ' -> ' + disp.status + ' by ' + disp.reviewedBy,
      actor: disp.reviewedBy,
      at: nowMs()
    });
    emitAction('resolvePayrollDispute', disp.employeeName + ' -> ' + disp.status);
    notifyListeners();
    return { ok: true, dispute: disp };
  }

  function moveCandidateStage(candId, stage, options) {
    var s = getState();
    var c = (s.candidates || []).find(function (item) { return item.id === candId; });
    if (!c) return { ok: false, error: 'Candidate not found.' };
    var opts = options || {};

    if (stage === 'Offer' && !opts.force && !c.contract) {
      return {
        ok: false,
        reason: 'contract_required',
        error: 'Contract Template must be generated & attached before moving candidate to Offer.'
      };
    }

    if (stage === 'Hired' && !opts.force) {
      var missing = [];
      var contractorSigned = Boolean(
        c.contract && (
          c.contract.status === 'Signed' ||
          c.contract.status === 'Pending CEO Signature' ||
          c.contract.signedByCandidate ||
          c.contract.contractAttachmentName
        )
      );
      if (!contractorSigned) {
        missing.push('Signed Contractor Agreement');
      }
      if (missing.length) {
        return {
          ok: false,
          reason: 'requirements_incomplete',
          missing: missing,
          error: 'Cannot mark Hired until requirements are met: ' + missing.join(', ')
        };
      }
    }

    c.stage = stage;
    var autoCreatedEmpRes = null;
    if (stage === 'Interview') {
      if (!c.examApprovalStatus || c.examApprovalStatus === 'Not Requested') {
        c.examApprovalStatus = 'Pending Exam';
      }
      c.interviewStatus = c.examApprovalStatus === 'Approved'
        ? 'Interview & Exam Approved'
        : (c.examAttachmentName ? 'Exam Attached · Pending Approval' : 'Interview · Exam Attachment Requested');
    } else if (stage === 'Offer') {
      c.interviewStatus = 'Offer Extended (' + ((c.contract && c.contract.status) || 'Draft') + ')';
    } else if (stage === 'Hired') {
      c.interviewStatus = 'Hired · Onboarding Completed & Active';
    } else if (stage === 'Onboarding') {
      c.interviewStatus = (c.aiOnboarding && c.aiOnboarding.status === 'activated')
        ? 'Activated · Ready to Mark Hired'
        : 'Onboarding · Completing 4-Step Portal';
    } else {
      c.interviewStatus = 'Moved to ' + stage;
    }

    syncRequisitionOpenings(null);
    syncCandidateTrainingArchives(s);
    emitAction('atsMove', c.name + ' -> ' + stage);
    markCandidateDirty(c);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return {
      ok: true,
      candidate: c,
      autoCreatedEmployee: autoCreatedEmpRes ? autoCreatedEmpRes.employee : null,
      employeeCreated: Boolean(autoCreatedEmpRes && autoCreatedEmpRes.created)
    };
  }

  function attachCandidateExam(candId, payload) {
    var s = getState();
    var c = (s.candidates || []).find(function (item) { return item.id === candId; });
    if (!c) return null;
    c.examAttachmentName = String((payload && payload.name) || 'Assessment_Exam.pdf').trim();
    c.examAttachmentData = (payload && payload.data) || '';
    c.examScore = payload && payload.score ? String(payload.score) : (c.examScore || '—');
    c.examApprovalStatus = 'Pending Approval';
    c.interviewStatus = 'Exam Attached (' + c.examAttachmentName + ') · Pending Approval';
    emitAction('attachCandidateExam', c.name + ' (' + c.examAttachmentName + ')');
    markCandidateDirty(c);
    notifyListeners();
    return c;
  }

  function reviewCandidateExam(candId, decision, score, note) {
    var s = getState();
    var c = (s.candidates || []).find(function (item) { return item.id === candId; });
    if (!c) return null;
    var actor = getActiveEmployee();
    c.examApprovalStatus = decision === 'Approved' ? 'Approved' : 'Rejected';
    if (score) {
      c.examScore = String(score);
      c.score = String(score);
    }
    c.examReviewedBy = actor ? actor.name : 'Manager';
    c.examReviewNote = String(note || '').trim();
    c.interviewStatus = c.examApprovalStatus === 'Approved'
      ? ('Exam Approved (' + (c.examScore || 'Passed') + ')')
      : 'Exam Rejected — Resubmission Needed';
    emitAction('reviewCandidateExam', c.name + ' -> ' + c.examApprovalStatus);
    markCandidateDirty(c);
    notifyListeners();
    return c;
  }

  function getHiredCandidateOnboardDraft(candId) {
    var s = getState();
    var cand = (s.candidates || []).find(function (c) { return c.id === candId; });
    if (!cand) return null;
    var req = (s.requisitions || []).find(function (r) { return r.id === cand.reqId; }) || {};
    var ctr = cand.contract || {};
    var nameParts = String(cand.name || '').trim().split(/\s+/);
    var first = nameParts[0] || '';
    var last = nameParts.slice(1).join(' ') || '';
    var clientName = ctr.client || req.client || 'iPermit';
    var stipendAmt = ctr.includeInternetStipend === false
      ? 0
      : Math.max(0, Number(ctr.internetStipendAmount !== undefined ? ctr.internetStipendAmount : (req.internetStipendAmount || 0)) || 0);
    var attachments = [];
    if (cand.resumeName) attachments.push({ id: uid('att'), name: cand.resumeName, category: 'Resume', data: cand.resumeData || '' });
    if (cand.examAttachmentName) attachments.push({ id: uid('att'), name: cand.examAttachmentName, category: 'Interview Exam', data: cand.examAttachmentData || '' });
    if (ctr.contractAttachmentName) attachments.push({ id: uid('att'), name: ctr.contractAttachmentName, category: 'Signed Contract', data: ctr.contractAttachmentData || '', candidateId: cand.id, contractId: ctr.id || '', signingUrl: ctr.signingUrl || '', googleDocUrl: ctr.googleDocUrl || '' });
    else if (ctr.id) attachments.push({ id: uid('att'), name: 'Independent_Contractor_Agreement_' + cand.name.replace(/\s+/g, '_') + '.html', category: 'Signed Contract', data: '', candidateId: cand.id, contractId: ctr.id || '', signingUrl: ctr.signingUrl || '', googleDocUrl: ctr.googleDocUrl || '' });
    return {
      candidateId: cand.id,
      firstName: first,
      lastName: last,
      email: cand.email || '',
      status: 'Hired',
      role: ctr.roleTitle || req.title || 'Final Inspections Scheduler',
      department: req.department || 'Delivery',
      location: req.location || 'Iloilo',
      assignedClient: clientName === 'Solari Staffing' ? 'Solari Staffing' : clientName,
      monthlyCompensation: Number(ctr.salaryOffered || req.salaryOffered || 32000),
      internetStipendAmount: stipendAmt,
      activeStartDate: cand.trainingStartDate || ctr.startDate || Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone),
      roles: ['Agent'],
      requirementAttachments: attachments
    };
  }

  function linkHiredCandidateToEmployee(candId, empId) {
    var s = getState();
    var cand = (s.candidates || []).find(function (c) { return c.id === candId; });
    if (!cand || !empId) return null;
    cand.linkedEmployeeId = empId;
    cand.interviewStatus = 'Hired · Linked to Employee Directory';
    emitAction('linkCandidateEmployee', cand.name + ' -> ' + empId);
    markCandidateDirty(cand);
    notifyListeners();
    return cand;
  }

  function autoCreateEmployeeFromHiredCandidate(candId, opts) {
    var s = getState();
    var cand = (s.candidates || []).find(function (c) { return c.id === candId; });
    if (!cand) return { ok: false, error: 'Candidate not found.' };
    s.employees = Array.isArray(s.employees) ? s.employees : [];

    var existing = cand.linkedEmployeeId
      ? s.employees.find(function (e) { return e && e.id === cand.linkedEmployeeId; })
      : null;
    if (!existing && cand.email) {
      var candMail = String(cand.email).trim().toLowerCase();
      existing = s.employees.find(function (e) {
        return e && String(e.email || '').trim().toLowerCase() === candMail;
      });
    }
    if (existing) {
      if (cand.trainingStartDate && !existing.trainingStartDate) {
        existing.trainingStartDate = cand.trainingStartDate;
      }
      cand.linkedEmployeeId = existing.id;
      cand.interviewStatus = 'Hired · User Account Ready (' + (existing.employeeId || existing.id) + ')';
      markCandidateDirty(cand);
      if (!(opts && opts.skipNotify)) notifyListeners();
      return { ok: true, employee: existing, created: false };
    }

    var draft = getHiredCandidateOnboardDraft(candId);
    if (!draft) return { ok: false, error: 'Unable to build onboard draft.' };
    var req = (s.requisitions || []).find(function (r) { return r && r.id === cand.reqId; }) || {};
    var ctr = cand.contract || {};
    var wfQuery = String(ctr.workflowName || req.assignedWorkflow || draft.role || '').trim().toLowerCase();
    var allProjs = getAllProjects ? getAllProjects() : [];
    var matchedProjs = [];
    if (wfQuery) {
      var exactProj = allProjs.find(function (p) {
        return p && (String(p.id || '').toLowerCase() === wfQuery || String(p.name || '').toLowerCase() === wfQuery);
      });
      if (!exactProj) {
        exactProj = allProjs.find(function (p) {
          return p && wfQuery.indexOf(String(p.name || '').toLowerCase()) !== -1;
        });
      }
      if (exactProj) matchedProjs.push(exactProj.id);
    }

    var emp = addEmployee({
      firstName: draft.firstName,
      lastName: draft.lastName,
      name: (draft.firstName + ' ' + draft.lastName).trim() || cand.name,
      status: 'Active',
      activeStartDate: draft.activeStartDate,
      trainingStartDate: cand.trainingStartDate || draft.activeStartDate,
      hireDate: draft.activeStartDate,
      email: draft.email,
      location: draft.location,
      role: draft.role,
      department: draft.department,
      assignedClient: draft.assignedClient,
      assignedWorkflows: matchedProjs,
      monthlyCompensation: draft.monthlyCompensation,
      internetStipendAmount: draft.internetStipendAmount !== undefined ? draft.internetStipendAmount : (ctr.includeInternetStipend === false ? 0 : (Number(ctr.internetStipendAmount || req.internetStipendAmount || 0))),
      roles: ['Agent'],
      requirementAttachments: draft.requirementAttachments || [],
      selectAfterAdd: false
    });
    if (!emp) return { ok: false, error: 'Failed to auto-create employee record.' };

    cand.linkedEmployeeId = emp.id;
    cand.interviewStatus = 'Hired · User Account Created (' + emp.employeeId + ')';
    s.auditTrail = Array.isArray(s.auditTrail) ? s.auditTrail : [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: emp.id,
      action: 'Hired Candidate Auto-Onboarded',
      detail: 'Auto-created user account ' + emp.name + ' (' + emp.employeeId + ' · ' + emp.email + ') from Recruitment Hired stage',
      actor: getActiveEmployee().name,
      at: nowMs()
    });
    markCandidateDirty(cand);
    emitAction('autoOnboardHired', cand.name + ' -> ' + emp.employeeId);
    if (!(opts && opts.skipNotify)) notifyListeners();
    return { ok: true, employee: emp, created: true };
  }

  function syncCandidateTrainingArchives(stateOverride) {
    var s = stateOverride || getState();
    var reqs = Array.isArray(s.requisitions) ? s.requisitions : [];
    var cands = Array.isArray(s.candidates) ? s.candidates : [];
    var tz = s.selectedTimezone || DEFAULT_PLATFORM_TZ;
    var todayDk = Solari.Time.getDateKeyInZone(nowMs(), tz);
    cands.forEach(function (c) {
      if (!c) return;
      var req = c.reqId ? reqs.find(function (r) { return r && r.id === c.reqId; }) : null;
      if (req) {
        c.client = String(req.client || c.client || 'iPermit').trim();
        if (req.assignedWorkflow) {
          c.workflow = String(req.assignedWorkflow).trim();
        } else if (!c.workflow) {
          c.workflow = 'General';
        }
      }
      var trainDk = String(c.trainingStartDate || '').trim();
      var isHiredOrOb = c.stage === 'Hired' || c.stage === 'Onboarding';
      if (isHiredOrOb && c.linkedEmployeeId && trainDk && /^\d{4}-\d{2}-\d{2}$/.test(trainDk)) {
        if (todayDk >= trainDk && !c.manuallyUnarchived) {
          c.archived = true;
          if (!c.archivedAt) c.archivedAt = nowMs();
          if (!c.archivedReason) c.archivedReason = 'Training Started (' + trainDk + ')';
        }
      } else if (!isHiredOrOb && c.archived) {
        c.archived = false;
        delete c.archivedAt;
        delete c.archivedReason;
      }
    });
    return cands;
  }

  function updateCandidateDetails(candId, patch) {
    var s = getState();
    var c = (s.candidates || []).find(function (item) { return item && item.id === candId; });
    if (!c || !patch) return null;
    if (patch.reqId !== undefined) {
      c.reqId = String(patch.reqId || '').trim();
    }
    var matchedReq = c.reqId ? (s.requisitions || []).find(function (r) { return r && r.id === c.reqId; }) : null;
    if (matchedReq) {
      c.client = String(matchedReq.client || '').trim();
      c.workflow = String(matchedReq.assignedWorkflow || patch.workflow || c.workflow || 'General').trim();
    } else {
      if (patch.client !== undefined) c.client = String(patch.client || '').trim();
      if (patch.workflow !== undefined) c.workflow = String(patch.workflow || '').trim();
    }
    if (patch.trainingStartDate !== undefined) {
      c.trainingStartDate = String(patch.trainingStartDate || '').trim();
      delete c.manuallyUnarchived;
      var linkedEmpT = c.linkedEmployeeId
        ? (s.employees || []).find(function (e) { return e && e.id === c.linkedEmployeeId; })
        : (c.email ? (s.employees || []).find(function (e) { return e && String(e.email || '').trim().toLowerCase() === String(c.email || '').trim().toLowerCase(); }) : null);
      if (linkedEmpT && c.trainingStartDate) {
        linkedEmpT.trainingStartDate = c.trainingStartDate;
      }
    }
    if (patch.recruitmentNotes !== undefined) {
      c.recruitmentNotes = String(patch.recruitmentNotes || '').trim();
      var noteActor = getActiveEmployee();
      c.recruitmentNotesUpdatedBy = (noteActor && noteActor.name) || 'HR';
      c.recruitmentNotesUpdatedAt = nowMs();
    }
    if (patch.archived !== undefined) {
      c.archived = !!patch.archived;
      if (c.archived) {
        c.archivedAt = nowMs();
        c.manuallyUnarchived = false;
      } else {
        c.manuallyUnarchived = true;
        c.archivedAt = null;
        c.archivedReason = '';
        if (c.applicantStatus === 'Rejected') {
          c.applicantStatus = 'Active';
        }
      }
    }
    c.updatedAt = nowMs();
    syncRequisitionOpenings(null);
    syncCandidateTrainingArchives(s);
    markCandidateDirty(c);
    markFullSyncDirty();
    emitAction('updateCandidateDetails', c.name);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return c;
  }

  function addCandidate(payload) {
    var s = getState();
    s.candidates = s.candidates || [];
    var matchedReqAdd = payload.reqId ? (s.requisitions || []).find(function (r) { return r && r.id === payload.reqId; }) : null;
    var c = {
      id: uid('cand'),
      reqId: payload.reqId,
      client: String((matchedReqAdd && matchedReqAdd.client) || payload.client || '').trim(),
      workflow: String((matchedReqAdd && matchedReqAdd.assignedWorkflow) || payload.workflow || '').trim(),
      name: (payload.name || '').trim(),
      email: (payload.email || '').trim(),
      phone: (payload.phone || '').trim(),
      address: (payload.address || '').trim(),
      experienceYears: (payload.experienceYears || '').toString().trim(),
      currentRole: (payload.currentRole || '').trim(),
      expectedSalary: (payload.expectedSalary || '').toString().trim(),
      availableStartDate: (payload.availableStartDate || '').trim(),
      trainingStartDate: (payload.trainingStartDate || '').trim(),
      wfhSetup: (payload.wfhSetup || '').trim(),
      linkedinUrl: (payload.linkedinUrl || '').trim(),
      coverNote: (payload.coverNote || '').trim(),
      recruitmentNotes: (payload.recruitmentNotes || '').trim(),
      source: (payload.source || '').trim(),
      stage: payload.stage || 'Applied',
      applicantStatus: payload.applicantStatus || 'Active',
      interviewStatus: payload.interviewStatus || 'Application Received',
      score: payload.score || '—',
      resumeName: (payload.resumeName || '').trim(),
      resumeData: payload.resumeData || '',
      examAttachmentName: '',
      examAttachmentData: '',
      examApprovalStatus: payload.stage === 'Interview' ? 'Pending Exam' : 'Not Requested',
      examScore: '',
      examReviewedBy: '',
      linkedEmployeeId: '',
      archived: !!payload.archived || payload.applicantStatus === 'Rejected',
      archivedReason: payload.applicantStatus === 'Rejected' ? 'Rejected' : '',
      contract: null,
      appliedDate: Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone),
      updatedAt: nowMs()
    };
    if (!c.name) return null;
    if (Array.isArray(s.deletedCandidateIds)) {
      s.deletedCandidateIds = s.deletedCandidateIds.filter(function (id) { return id !== c.id; });
    }
    markCandidateDirty(c);
    markFullSyncDirty();
    s.candidates.unshift(c);
    syncRequisitionOpenings(c.reqId);
    syncCandidateTrainingArchives(s);
    emitAction('addCandidate', c.name);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return c;
  }

  function setCandidateApplicantStatus(candId, status) {
    var s = getState();
    var c = (s.candidates || []).find(function (item) { return item && item.id === candId; });
    if (!c) return { ok: false, error: 'Candidate not found.' };
    var allowed = ['Active', 'Accepted', 'Fail', 'Rejected', 'No Show', 'Reprofiled'];
    var clean = allowed.indexOf(status) !== -1 ? status : 'Active';
    c.applicantStatus = clean;
    if (clean === 'Rejected') {
      c.archived = true;
      c.archivedReason = 'Rejected';
      c.archivedAt = nowMs();
      delete c.manuallyUnarchived;
    } else if (c.archivedReason === 'Rejected' && c.stage !== 'Hired') {
      c.archived = false;
      delete c.archivedReason;
      delete c.archivedAt;
    }
    c.updatedAt = nowMs();
    s.auditTrail = Array.isArray(s.auditTrail) ? s.auditTrail : [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: getActiveEmployee().id,
      action: 'Applicant Status Updated',
      detail: c.name + ' status set to ' + clean + (clean === 'Rejected' ? ' (Archived)' : ''),
      actor: getActiveEmployee().name,
      at: nowMs()
    });
    emitAction('candidateApplicantStatus', c.name + ' -> ' + clean);
    markCandidateDirty(c);
    markFullSyncDirty();
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, candidate: c, applicantStatus: clean };
  }

  function deleteCandidate(candId) {
    var s = getState();
    var targetCand = (s.candidates || []).find(function (c) { return c && c.id === candId; });
    var before = (s.candidates || []).length;
    s.candidates = (s.candidates || []).filter(function (c) { return c.id !== candId; });
    if (s.candidates.length === before) return false;
    s.contracts = (s.contracts || []).filter(function (x) { return x && x.candidateId !== candId; });
    s.deletedCandidateIds = Array.isArray(s.deletedCandidateIds) ? s.deletedCandidateIds : [];
    if (s.deletedCandidateIds.indexOf(candId) === -1) s.deletedCandidateIds.push(candId);
    if (pendingDeletedCandidateIds.indexOf(candId) === -1) pendingDeletedCandidateIds.push(candId);
    delete dirtyCandidateIds[candId];
    syncRequisitionOpenings(targetCand ? targetCand.reqId : null);
    emitAction('deleteCandidate', candId);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return true;
  }

  function computeContractStatus(ctr) {
    if (!ctr) return 'Pending Signature';
    var hasCandSig = Boolean(ctr.signedByCandidate || ctr.contractAttachmentName);
    var reqCeo = ctr.requireCeoSignature !== false;
    var hasCeoSig = !reqCeo || Boolean(ctr.ceoSignedBy || ctr.contractAttachmentName);
    if (hasCandSig && hasCeoSig) return 'Signed';
    if (hasCandSig && !hasCeoSig) return 'Pending CEO Signature';
    if (!hasCandSig && ctr.ceoSignedBy) return 'Pending Contractor Signature';
    return 'Pending Signature';
  }

  function saveCandidateContract(candId, payload) {
    var s = getState();
    s.contracts = s.contracts || [];
    var cand = (s.candidates || []).find(function (c) { return c.id === candId; });
    if (!cand) return null;
    var req = (s.requisitions || []).find(function (r) { return r.id === cand.reqId; }) || {};
    if (payload.contractorAddress) cand.address = String(payload.contractorAddress).trim();
    var prevCtr = cand.contract || {};
    var contract = {
      id: uid('ctr'),
      candidateId: cand.id,
      candidateName: cand.name,
      candidateEmail: cand.email || '',
      contractorAddress: (payload.contractorAddress || cand.address || 'The Philippines').trim(),
      roleTitle: (payload.roleTitle || 'Final Inspections Scheduler').trim(),
      workflowName: (payload.workflowName || req.assignedWorkflow || payload.roleTitle || 'Final Inspection').trim(),
      engagementScope: (payload.engagementScope || '').trim(),
      client: (payload.client || req.client || 'iPermit').trim(),
      skillset: payload.skillset || req.skillset || 'Non-Voice',
      salaryOffered: Number(payload.salaryOffered) || 32000,
      includeInternetStipend: payload.includeInternetStipend !== undefined ? !!payload.includeInternetStipend : true,
      internetStipendAmount: payload.includeInternetStipend === false ? 0 : (Number(payload.internetStipendAmount) || 2000),
      startDate: payload.startDate || Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone),
      companyRep: ((payload.companyRep && String(payload.companyRep).trim() !== 'JP Zapanta') ? String(payload.companyRep).trim() : getCeoName(s)),
      companyRepTitle: ((payload.companyRepTitle && String(payload.companyRepTitle).trim() !== 'CEO' && String(payload.companyRepTitle).trim() !== 'CEO / Authorized Signatory') ? String(payload.companyRepTitle).trim() : 'Chief Executive Officer'),
      requireCeoSignature: payload.requireCeoSignature !== undefined ? !!payload.requireCeoSignature : (prevCtr.requireCeoSignature !== undefined ? !!prevCtr.requireCeoSignature : true),
      ceoSignedBy: (payload.ceoSignedBy !== undefined ? String(payload.ceoSignedBy || '') : String(prevCtr.ceoSignedBy || '')).trim(),
      ceoSignatureData: payload.ceoSignatureData || prevCtr.ceoSignatureData || '',
      ceoTitle: (payload.ceoTitle || prevCtr.ceoTitle || 'Chief Executive Officer').trim(),
      ceoSignedAt: payload.ceoSignedAt || prevCtr.ceoSignedAt || null,
      signedByCandidate: (payload.signedByCandidate !== undefined ? String(payload.signedByCandidate || '') : String(prevCtr.signedByCandidate || '')).trim(),
      signedSignatureData: payload.signedSignatureData || prevCtr.signedSignatureData || '',
      contractAttachmentName: (payload.contractAttachmentName || '').trim(),
      contractAttachmentData: payload.contractAttachmentData || '',
      googleDocUrl: payload.googleDocUrl || prevCtr.googleDocUrl || '',
      googleDocId: payload.googleDocId || prevCtr.googleDocId || '',
      emailStatus: payload.emailStatus || prevCtr.emailStatus || 'Pending',
      emailProvider: payload.emailProvider || prevCtr.emailProvider || '',
      emailDispatchedAt: payload.emailDispatchedAt || prevCtr.emailDispatchedAt || null,
      signingToken: '',
      signingUrl: '',
      ceoSigningToken: '',
      ceoSigningUrl: '',
      signedAt: null,
      status: 'Pending Signature',
      createdAt: nowMs()
    };
    var existingToken = prevCtr.signingToken || payload.signingToken || (uid('sig') + '-' + Math.random().toString(36).slice(2, 8));
    var existingCeoToken = prevCtr.ceoSigningToken || payload.ceoSigningToken || ('ceo-' + existingToken);
    var signBaseUrl = (global.location && global.location.origin && global.location.origin.indexOf('http') === 0)
      ? (global.location.origin + (global.location.pathname && global.location.pathname.indexOf('qa.html') !== -1 ? '/qa.html' : '/'))
      : 'https://erp.solaristaffing.net/';
    contract.signingToken = existingToken;
    contract.signingUrl = payload.signingUrl || prevCtr.signingUrl || (signBaseUrl + '?sign=' + encodeURIComponent(existingToken));
    contract.ceoSigningToken = existingCeoToken;
    contract.ceoSigningUrl = payload.ceoSigningUrl || prevCtr.ceoSigningUrl || (signBaseUrl + '?sign=' + encodeURIComponent(existingCeoToken) + '&role=ceo');
    if (contract.signedByCandidate || contract.contractAttachmentName) {
      contract.signedAt = prevCtr.signedAt || nowMs();
    }
    if (contract.ceoSignedBy && !contract.ceoSignedAt) {
      contract.ceoSignedAt = nowMs();
    }
    contract.status = computeContractStatus(contract);
    if (payload.candidateEmail && String(payload.candidateEmail).trim()) {
      cand.email = String(payload.candidateEmail).trim();
      contract.candidateEmail = cand.email;
    }
    cand.contract = contract;
    if (payload.targetStage === 'Offer' && cand.stage !== 'Offer' && cand.stage !== 'Hired') {
      cand.stage = 'Offer';
      cand.interviewStatus = 'Offer Extended (' + contract.status + ')';
    } else if (contract.status === 'Signed' && cand.stage === 'Offer' && cand.examApprovalStatus === 'Approved') {
      cand.stage = 'Hired';
      cand.interviewStatus = 'Hired · Ready for AI Onboarding (Contract Fully Executed)';
    } else if (contract.status === 'Pending CEO Signature') {
      cand.interviewStatus = 'Contractor Signed · Awaiting CEO Counter-Signature';
    }
    s.contracts = [contract].concat((s.contracts || []).filter(function (x) { return x.candidateId !== cand.id; }));
    syncRequisitionOpenings(cand.reqId);
    markCandidateDirty(cand);
    emitAction('saveContract', cand.name + ' (' + contract.status + ')');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return contract;
  }

  function updateCandidateContractDelivery(candId, patch) {
    var s = getState();
    var cand = (s.candidates || []).find(function (c) { return c.id === candId; });
    if (!cand || !cand.contract || !patch) return null;
    if (patch.googleDocUrl !== undefined) cand.contract.googleDocUrl = patch.googleDocUrl;
    if (patch.googleDocId !== undefined) cand.contract.googleDocId = patch.googleDocId;
    if (patch.emailStatus !== undefined) cand.contract.emailStatus = patch.emailStatus;
    if (patch.emailProvider !== undefined) cand.contract.emailProvider = patch.emailProvider;
    if (patch.emailDispatchedAt !== undefined) cand.contract.emailDispatchedAt = patch.emailDispatchedAt;
    var listIdx = (s.contracts || []).findIndex(function (x) { return x.candidateId === cand.id; });
    if (listIdx >= 0) s.contracts[listIdx] = cand.contract;
    syncRequisitionOpenings(cand.reqId);
    markCandidateDirty(cand);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return cand.contract;
  }

  function applyContractExecutionState(s, cand, signerActor, actionLabel, detailMsg) {
    cand.contract.status = computeContractStatus(cand.contract);
    if (cand.contract.status === 'Signed' && cand.stage === 'Offer') {
      cand.stage = 'Hired';
      cand.interviewStatus = 'Hired · Ready for AI Onboarding (Contract Executed)';
    } else if (cand.contract.status === 'Pending CEO Signature') {
      cand.interviewStatus = 'Contractor Signed · Ready for Hired (CEO Counter-Signature Optional)';
    } else if (cand.contract.status === 'Pending Contractor Signature') {
      cand.interviewStatus = 'CEO Pre-Signed · Awaiting Contractor E-Signature';
    }
    var listIdx = (s.contracts || []).findIndex(function (x) { return x.candidateId === cand.id; });
    if (listIdx >= 0) s.contracts[listIdx] = cand.contract;
    syncRequisitionOpenings(cand.reqId);
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: getActiveEmployee().id,
      action: actionLabel,
      detail: detailMsg,
      actor: signerActor,
      at: nowMs()
    });
    emitAction('signContract', cand.name + ' -> ' + cand.contract.status);
    markCandidateDirty(cand);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
  }

  function signContractByToken(token, payload) {
    var s = getState();
    var cleanTok = String(token || '').trim();
    if (!cleanTok) return { ok: false, error: 'Missing signing token.' };
    var cand = (s.candidates || []).find(function (c) {
      return c && c.contract && (c.contract.signingToken === cleanTok || c.contract.ceoSigningToken === cleanTok || c.contract.id === cleanTok);
    });
    if (!cand || !cand.contract) return { ok: false, error: 'Contract not found for this signing token.' };
    var isCeoRole = (payload && payload.signerRole === 'ceo') || cand.contract.ceoSigningToken === cleanTok;
    var signerName = String((payload && (isCeoRole ? (payload.ceoSignedBy || payload.signedByCandidate) : payload.signedByCandidate)) || '').trim();
    if (!signerName) return { ok: false, error: 'Full legal name is required to sign.' };

    if (isCeoRole) {
      cand.contract.ceoSignedBy = signerName;
      if (payload && payload.ceoTitle) cand.contract.ceoTitle = String(payload.ceoTitle).trim();
      if (payload && (payload.ceoSignatureData || payload.signedSignatureData)) {
        cand.contract.ceoSignatureData = String(payload.ceoSignatureData || payload.signedSignatureData);
      }
      cand.contract.ceoSignedAt = nowMs();
      applyContractExecutionState(s, cand, signerName, 'CEO Counter-Signed Contract', cand.name + ' agreement counter-signed by CEO ' + signerName);
    } else {
      cand.contract.signedByCandidate = signerName;
      if (payload && payload.signedSignatureData) cand.contract.signedSignatureData = String(payload.signedSignatureData);
      cand.contract.signedAt = nowMs();
      applyContractExecutionState(s, cand, signerName, 'Contractor E-Signed Contract', cand.name + ' electronically signed contract (' + (cand.contract.workflowName || cand.contract.roleTitle) + ')');
    }
    return { ok: true, contract: cand.contract, candidate: cand, signerRole: isCeoRole ? 'ceo' : 'contractor' };
  }

  function signContractByCeo(candId, payload) {
    if (!isAdminOrCeo()) {
      return { ok: false, error: 'Only Admin or CEO can execute the CEO counter-signature.' };
    }
    var s = getState();
    var cand = (s.candidates || []).find(function (c) { return c.id === candId; });
    if (!cand || !cand.contract) return { ok: false, error: 'Candidate contract not found.' };
    var actor = getActiveEmployee();
    var ceoName = String((payload && payload.ceoSignedBy) || getCeoName(s) || 'Daryl Llorca').trim();
    var ceoTitle = String((payload && payload.ceoTitle) || 'Chief Executive Officer').trim();
    cand.contract.ceoSignedBy = ceoName;
    cand.contract.ceoTitle = ceoTitle;
    if (payload && payload.ceoSignatureData) cand.contract.ceoSignatureData = String(payload.ceoSignatureData);
    cand.contract.ceoSignedAt = nowMs();
    applyContractExecutionState(s, cand, ceoName, 'CEO Counter-Signed Contract', cand.name + ' contract counter-signed by ' + ceoName);
    return { ok: true, contract: cand.contract, candidate: cand };
  }

  function setIntegrationConfig(key, value) {
    var s = getState();
    s.integrations = s.integrations || {};
    if (key === 'googleContractWebhookUrl') {
      var incomingHook = String(value || '').trim();
      var eodHook = String((s.integrations.eodReportConfig && s.integrations.eodReportConfig.eodEmailWebhookUrl) || '').trim();
      if (incomingHook && eodHook && incomingHook === eodHook) {
        return Object.assign({}, s.integrations, { rejectedEodMailerUrl: true });
      }
      s.integrations[key] = incomingHook;
    } else if (key === 'googleContractSenderEmail') {
      s.integrations[key] = String(value || 'jp@solaristaffing.com').trim() || 'jp@solaristaffing.com';
    } else {
      s.integrations[key] = value;
    }
    emitAction('setIntegration', key);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return s.integrations;
  }

  function normalizeRocketChatUrl(raw) {
    var txt = String(raw || '').trim();
    if (!txt) return '';
    if (!/^https?:\/\//i.test(txt)) {
      if (/^[a-z0-9.-]+\.[a-z]{2,}(?:\/.*)?$/i.test(txt)) {
        txt = 'https://' + txt;
      } else {
        return '';
      }
    }
    try {
      var u = new URL(txt);
      var host = String(u.hostname || '').toLowerCase();
      var isLocal = host === 'localhost' || host === '127.0.0.1';
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLocal)) {
        return '';
      }
      var cleanPath = String(u.pathname || '').replace(/\/+$/, '');
      return u.origin + (cleanPath && cleanPath !== '/' ? cleanPath : '');
    } catch (e) {
      return '';
    }
  }

  function getLeavePolicyConfig() {
    var s = getState();
    var raw = (s.integrations && s.integrations.leavePolicy && typeof s.integrations.leavePolicy === 'object')
      ? s.integrations.leavePolicy
      : {};
    var rawNotice = raw.ptoAdvanceNoticeDays !== undefined ? Number(raw.ptoAdvanceNoticeDays) : 14;
    return {
      allowSickBackfileInCutoff: raw.allowSickBackfileInCutoff !== false,
      ptoAdvanceNoticeDays: (!isNaN(rawNotice) && rawNotice >= 0) ? Math.floor(rawNotice) : 14,
      updatedAt: String(raw.updatedAt || '')
    };
  }

  function setLeavePolicyConfig(patch) {
    if (!isManagerOrUp() && !hasPermission('approve_pto')) {
      return { ok: false, error: 'Permission denied: Manager or Leave Approver access required.' };
    }
    var s = getState();
    s.integrations = s.integrations || {};
    var prev = getLeavePolicyConfig();
    var p = patch || {};
    var nextNotice = prev.ptoAdvanceNoticeDays;
    if (p.ptoAdvanceNoticeDays !== undefined && p.ptoAdvanceNoticeDays !== '') {
      var parsedNotice = Number(p.ptoAdvanceNoticeDays);
      if (!isNaN(parsedNotice) && parsedNotice >= 0) {
        nextNotice = Math.min(90, Math.floor(parsedNotice));
      }
    }
    s.integrations.leavePolicy = {
      allowSickBackfileInCutoff: p.allowSickBackfileInCutoff !== undefined ? Boolean(p.allowSickBackfileInCutoff) : prev.allowSickBackfileInCutoff,
      ptoAdvanceNoticeDays: nextNotice,
      updatedAt: new Date(nowMs()).toISOString()
    };
    var actor = getActiveEmployee();
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: actor ? actor.id : '',
      action: 'Leave Filing Policy Updated',
      detail: 'Sick Leave cut-off back-filing: ' + (s.integrations.leavePolicy.allowSickBackfileInCutoff ? 'Enabled' : 'Disabled') + ' · PTO advance notice: ' + nextNotice + ' days',
      actor: actor ? actor.name : 'Manager',
      at: nowMs()
    });
    localStateMutationSeq++;
    markFullSyncDirty();
    emitAction('setLeavePolicyConfig', (s.integrations.leavePolicy.allowSickBackfileInCutoff ? 'sl_cutoff=on' : 'sl_cutoff=off') + ',pto_notice=' + nextNotice);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, config: Object.assign({}, s.integrations.leavePolicy) };
  }

  function getRocketChatConfig() {
    var s = getState();
    var raw = (s.integrations && s.integrations.rocketChat && typeof s.integrations.rocketChat === 'object')
      ? s.integrations.rocketChat
      : {};
    return {
      enabled: Boolean(raw.enabled),
      workspaceUrl: normalizeRocketChatUrl(raw.workspaceUrl || ''),
      defaultPath: String(raw.defaultPath || 'home').replace(/^\/+/, '').trim() || 'home',
      compactLayout: Boolean(raw.compactLayout),
      sentinelWebhookUrl: normalizeRocketChatUrl(raw.sentinelWebhookUrl || ''),
      videoRoomPrefix: String(raw.videoRoomPrefix || 'SolariStaffing').replace(/[^a-zA-Z0-9_-]/g, '') || 'SolariStaffing',
      updatedAt: String(raw.updatedAt || '')
    };
  }

  function isRocketChatActive() {
    var cfg = getRocketChatConfig();
    return Boolean(cfg.enabled && cfg.workspaceUrl);
  }

  function buildRocketChatEmbedUrl(cfgOverride, opts) {
    var cfg = cfgOverride || getRocketChatConfig();
    var base = normalizeRocketChatUrl(cfg && cfg.workspaceUrl);
    if (!base) return '';
    var relPath = String((cfg && cfg.defaultPath) || 'home').replace(/^\/+/, '').trim() || 'home';
    var url = base + '/' + relPath;
    if (cfg && cfg.compactLayout && !(opts && opts.fullWorkspace)) {
      url += (url.indexOf('?') === -1 ? '?' : '&') + 'layout=embedded';
    }
    return url;
  }

  function setRocketChatConfig(patch) {
    var s = getState();
    s.integrations = s.integrations || {};
    var prev = getRocketChatConfig();
    var p = patch || {};
    var nextUrl = prev.workspaceUrl;
    if (p.workspaceUrl !== undefined) {
      var rawInput = String(p.workspaceUrl || '').trim();
      if (!rawInput) {
        nextUrl = '';
      } else {
        var normUrl = normalizeRocketChatUrl(rawInput);
        if (!normUrl) {
          return {
            ok: false,
            error: 'Please enter a valid https:// Rocket.Chat workspace URL (e.g. https://solari.rocket.chat).'
          };
        }
        nextUrl = normUrl;
      }
    }
    var nextPath = p.defaultPath !== undefined
      ? (String(p.defaultPath || 'home').replace(/^\/+/, '').trim() || 'home')
      : prev.defaultPath;
    var nextHookUrl = prev.sentinelWebhookUrl;
    if (p.sentinelWebhookUrl !== undefined) {
      var rawHook = String(p.sentinelWebhookUrl || '').trim();
      if (!rawHook) {
        nextHookUrl = '';
      } else {
        var normHook = normalizeRocketChatUrl(rawHook);
        if (!normHook) {
          return { ok: false, error: 'Please enter a valid https:// Rocket.Chat Incoming Webhook URL.' };
        }
        nextHookUrl = normHook;
      }
    }
    var nextVideoPrefix = p.videoRoomPrefix !== undefined
      ? (String(p.videoRoomPrefix || 'SolariStaffing').replace(/[^a-zA-Z0-9_-]/g, '') || 'SolariStaffing')
      : prev.videoRoomPrefix;
    s.integrations.rocketChat = {
      enabled: p.enabled !== undefined ? Boolean(p.enabled) : prev.enabled,
      workspaceUrl: nextUrl,
      defaultPath: nextPath,
      compactLayout: p.compactLayout !== undefined ? Boolean(p.compactLayout) : prev.compactLayout,
      sentinelWebhookUrl: nextHookUrl,
      videoRoomPrefix: nextVideoPrefix,
      updatedAt: new Date().toISOString()
    };
    localStateMutationSeq++;
    emitAction('setRocketChatConfig', nextUrl || 'disabled');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    if (s.integrations.rocketChat.enabled && s.integrations.rocketChat.workspaceUrl && Solari.ChatRealtime && typeof Solari.ChatRealtime.disconnect === 'function') {
      Solari.ChatRealtime.disconnect();
    }
    return {
      ok: true,
      config: Object.assign({}, s.integrations.rocketChat)
    };
  }

  function normalizeUsBrowserUrl(raw) {
    var txt = String(raw || '').trim();
    if (!txt) return '';
    try {
      var u = new URL(txt);
      if (u.protocol !== 'https:') return '';
      var cleanPath = String(u.pathname || '').replace(/\/+$/, '');
      return u.origin + (cleanPath && cleanPath !== '/' ? cleanPath : '');
    } catch (e) {
      return '';
    }
  }

  function getUsPortalBrowserConfig() {
    var s = getState();
    var raw = (s.integrations && s.integrations.usPortalBrowser && typeof s.integrations.usPortalBrowser === 'object')
      ? s.integrations.usPortalBrowser
      : {};
    var rawSeatUrls = (raw.seatUrls && typeof raw.seatUrls === 'object' && !Array.isArray(raw.seatUrls)) ? raw.seatUrls : {};
    var seatUrls = {};
    Object.keys(rawSeatUrls).forEach(function (k) {
      var nu = normalizeUsBrowserUrl(rawSeatUrls[k] || '');
      if (k && nu) seatUrls[k] = nu;
    });
    var seatPool = Array.isArray(raw.seatPool)
      ? raw.seatPool.map(function (x) { return normalizeUsBrowserUrl(x || ''); }).filter(Boolean)
      : [];
    return {
      enabled: Boolean(raw.enabled),
      browserUrl: normalizeUsBrowserUrl(raw.browserUrl || ''),
      regionLabel: String(raw.regionLabel || 'US-West (California)').trim() || 'US-West (California)',
      provider: String(raw.provider || 'Kasm Workspaces Free (US Chrome)').trim() || 'Kasm Workspaces Free (US Chrome)',
      seatUrls: seatUrls,
      seatPool: seatPool,
      updatedAt: String(raw.updatedAt || '')
    };
  }

  function resolveUsBrowserUrlForEmployee(emp) {
    var cfg = getUsPortalBrowserConfig();
    var target = emp || getActiveEmployee();
    if (target && target.id && cfg.seatUrls && cfg.seatUrls[target.id]) {
      return {
        url: cfg.seatUrls[target.id],
        seatLabel: 'Private Seat (' + (target.name || target.id) + ')',
        isDedicated: true
      };
    }
    var isUsSeatWf = target && Array.isArray(target.assignedWorkflows) &&
      (target.assignedWorkflows.indexOf('ipermit-final-inspection') !== -1 || target.assignedWorkflows.indexOf('ipermit-permit-application') !== -1);
    if (isUsSeatWf && cfg.seatPool && cfg.seatPool.length) {
      var s = getState();
      var fiEmps = (s.employees || []).filter(function (e) {
        return e && e.status !== 'Inactive' && e.status !== 'Terminated' &&
          Array.isArray(e.assignedWorkflows) &&
          (e.assignedWorkflows.indexOf('ipermit-final-inspection') !== -1 || e.assignedWorkflows.indexOf('ipermit-permit-application') !== -1);
      });
      var idx = fiEmps.findIndex(function (e) { return e.id === target.id; });
      if (idx >= 0) {
        return {
          url: cfg.seatPool[idx % cfg.seatPool.length],
          seatLabel: 'Dedicated Seat (' + (target.name || 'FI Agent') + ')',
          isDedicated: true
        };
      }
    }
    return {
      url: cfg.browserUrl,
      seatLabel: 'Admin / Overflow Seat',
      isDedicated: false
    };
  }

  function isUsPortalBrowserActive() {
    var cfg = getUsPortalBrowserConfig();
    var hasPool = Array.isArray(cfg.seatPool) && cfg.seatPool.length > 0;
    var hasMap = cfg.seatUrls && Object.keys(cfg.seatUrls).length > 0;
    return Boolean(cfg.enabled && (cfg.browserUrl || hasPool || hasMap));
  }

  function setUsPortalBrowserConfig(patch) {
    var s = getState();
    s.integrations = s.integrations || {};
    var prev = getUsPortalBrowserConfig();
    var p = patch || {};
    var nextUrl = prev.browserUrl;
    if (p.browserUrl !== undefined) {
      var rawInput = String(p.browserUrl || '').trim();
      if (!rawInput) {
        nextUrl = '';
      } else {
        var normUrl = normalizeUsBrowserUrl(rawInput);
        if (!normUrl) {
          return {
            ok: false,
            error: 'Please enter a valid https:// US Remote Browser URL (e.g. https://browser.solaristaffing.net).'
          };
        }
        nextUrl = normUrl;
      }
    }
    var nextRegion = p.regionLabel !== undefined
      ? (String(p.regionLabel || 'US-West (California)').trim() || 'US-West (California)')
      : prev.regionLabel;
    var nextProvider = p.provider !== undefined
      ? (String(p.provider || 'Kasm Workspaces Free (US Chrome)').trim() || 'Kasm Workspaces Free (US Chrome)')
      : prev.provider;
    var nextSeatUrls = prev.seatUrls ? Object.assign({}, prev.seatUrls) : {};
    if (p.seatUrls && typeof p.seatUrls === 'object' && !Array.isArray(p.seatUrls)) {
      nextSeatUrls = {};
      Object.keys(p.seatUrls).forEach(function (k) {
        var nu = normalizeUsBrowserUrl(p.seatUrls[k] || '');
        if (k && nu) nextSeatUrls[k] = nu;
      });
    }
    var nextSeatPool = Array.isArray(prev.seatPool) ? prev.seatPool.slice() : [];
    if (Array.isArray(p.seatPool)) {
      nextSeatPool = p.seatPool.map(function (x) { return normalizeUsBrowserUrl(x || ''); }).filter(Boolean);
    }
    s.integrations.usPortalBrowser = {
      enabled: p.enabled !== undefined ? Boolean(p.enabled) : prev.enabled,
      browserUrl: nextUrl,
      regionLabel: nextRegion,
      provider: nextProvider,
      seatUrls: nextSeatUrls,
      seatPool: nextSeatPool,
      updatedAt: new Date().toISOString()
    };
    localStateMutationSeq++;
    emitAction('setUsPortalBrowserConfig', nextUrl || 'disabled');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return {
      ok: true,
      config: Object.assign({}, s.integrations.usPortalBrowser)
    };
  }

  function sendCandidateContractWorkspaceEmail(candId, contractOverride) {
    var s = getState();
    var cand = (s.candidates || []).find(function (c) { return c.id === candId; });
    if (!cand) return Promise.resolve({ ok: false, error: 'Candidate not found.' });
    var ctr = contractOverride || cand.contract;
    if (!ctr) return Promise.resolve({ ok: false, error: 'Save contract before dispatching.' });
    var integrations = s.integrations || {};
    var eodHook = String((integrations.eodReportConfig && integrations.eodReportConfig.eodEmailWebhookUrl) || '').trim();
    var contractHook = String(integrations.googleContractWebhookUrl || '').trim();
    if (eodHook && contractHook === eodHook) contractHook = '';
    var senderEmail = String(integrations.googleContractSenderEmail || 'jp@solaristaffing.com').trim() || 'jp@solaristaffing.com';
    var body = Object.assign({}, ctr, {
      candidateEmail: ctr.candidateEmail || cand.email || '',
      senderEmail: senderEmail,
      ccEmails: ['daryl@solaristaffing.com', 'jp@solaristaffing.com'],
      webhookUrl: contractHook,
      candidate: {
        id: cand.id,
        reqId: cand.reqId || '',
        name: cand.name || '',
        email: cand.email || '',
        address: cand.address || '',
        stage: cand.stage || 'Offer',
        interviewStatus: cand.interviewStatus || '',
        score: cand.score || '—',
        resumeName: cand.resumeName || '',
        examAttachmentName: cand.examAttachmentName || '',
        examApprovalStatus: cand.examApprovalStatus || 'Not Requested',
        examScore: cand.examScore || '',
        appliedDate: cand.appliedDate || '',
        updatedAt: cand.updatedAt || nowMs()
      }
    });
    if (!isCloudSyncEnabled() && !global.SOLARI_API_BASE_URL) {
      return Promise.resolve({ ok: false, configured: false, reason: 'missing_webhook_or_email_secret' });
    }
    return callBackendApi('/api/send-contract-email', 'POST', body).then(function (res) {
      if (res && res.ok && (res.emailSent || res.googleDocUrl)) {
        updateCandidateContractDelivery(cand.id, {
          googleDocUrl: res.googleDocUrl || '',
          googleDocId: res.googleDocId || '',
          emailStatus: res.emailSent ? ('Sent (' + (res.provider || 'Workspace') + ')') : 'Doc Created',
          emailProvider: res.provider || 'google_workspace',
          emailDispatchedAt: nowMs()
        });
      }
      return res;
    }).catch(function (err) {
      return { ok: false, configured: false, reason: 'request_failed', error: (err && err.message) || 'Dispatch failed.' };
    });
  }

  var REQUISITION_STATUSES = ['Open', 'On Hold', 'Canceled', 'Closed'];

  function normalizeRequisitionStatus(raw) {
    var st = String(raw || 'Open').trim();
    var lc = st.toLowerCase();
    if (lc === 'on hold' || lc === 'hold') return 'On Hold';
    if (lc === 'canceled' || lc === 'cancelled') return 'Canceled';
    if (lc === 'closed' || lc === 'filled') return 'Closed';
    return 'Open';
  }

  function buildRequisitionAnnouncementData(r, s) {
    var compStr = '₱' + Number(r.salaryOffered || 32000).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '/mo' +
      (r.includeInternetStipend ? (' + ₱' + Number(r.internetStipendAmount || 1500).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ' Internet Stipend') : '');
    var wfText = r.assignedWorkflow ? (' · Workflow: ' + r.assignedWorkflow) : '';
    var jdName = r.jobDescriptionName || r.resumeAttachmentName || '';
    var jdSummary = r.jobDescriptionSummary || '';
    var totalOpen = Math.max(1, Number(r.openings || 1));
    var hiredCnt = Math.max(0, Number(r.hiredCount || 0));
    var remOpen = r.remainingOpenings !== undefined ? Math.max(0, Number(r.remainingOpenings)) : Math.max(0, totalOpen - hiredCnt);
    var openingsLine = hiredCnt > 0
      ? ('• Openings: ' + remOpen + ' remaining of ' + totalOpen + ' seat(s) (' + hiredCnt + ' hired) | Skillset: ' + (r.skillset || 'Non-Voice') + ' | Location: ' + (r.location || 'Iloilo, PH'))
      : ('• Openings: ' + totalOpen + ' seat(s) | Skillset: ' + (r.skillset || 'Non-Voice') + ' | Location: ' + (r.location || 'Iloilo, PH'));
    var bodyLines = [
      '@all New Job Opening Alert! Solari Staffing is now accepting candidates & referrals for ' + r.title + '.',
      '• Client: ' + r.client + (r.assignedWorkflow ? (' | Workflow: ' + r.assignedWorkflow) : ''),
      openingsLine,
      '• Compensation: ' + compStr + ' | Hiring Manager: ' + (r.hiringManager || 'Solari Recruitment')
    ];
    if (jdName) bodyLines.push('• Job Description Attached: ' + jdName);
    if (jdSummary) bodyLines.push('• Role Overview: ' + jdSummary);
    return {
      pinned: true,
      type: 'job-opening',
      requisitionId: r.id,
      category: 'RecruitCaster',
      title: 'Now Hiring: ' + r.title + ' (' + r.client + wfText + ')',
      body: bodyLines.join('\n'),
      jobMeta: {
        reqId: r.id,
        title: r.title,
        client: r.client,
        workflow: r.assignedWorkflow || '',
        department: r.department || 'Delivery',
        location: r.location || 'Iloilo, PH',
        openings: totalOpen,
        hiredCount: hiredCnt,
        remainingOpenings: remOpen,
        status: normalizeRequisitionStatus(r.status || 'Open'),
        skillset: r.skillset || 'Non-Voice',
        salaryOffered: Number(r.salaryOffered) || 32000,
        includeInternetStipend: !!r.includeInternetStipend,
        internetStipendAmount: r.includeInternetStipend ? (Number(r.internetStipendAmount) || 1500) : 0,
        jobDescriptionName: jdName,
        jobDescriptionSummary: jdSummary,
        hiringManager: r.hiringManager || ''
      }
    };
  }

  function createOrSyncRequisitionAnnouncement(s, r, onlySyncExisting) {
    if (!s || !r) return null;
    s.announcements = Array.isArray(s.announcements) ? s.announcements : [];
    var existingAnn = s.announcements.find(function (a) {
      return a && (a.requisitionId === r.id || (a.id && r.announcementId && a.id === r.announcementId) || (a.jobMeta && a.jobMeta.reqId === r.id));
    }) || null;
    var data = buildRequisitionAnnouncementData(r, s);
    var normReqSt = normalizeRequisitionStatus(r.status || 'Open');
    if (existingAnn) {
      existingAnn.category = 'RecruitCaster';
      existingAnn.type = 'job-opening';
      existingAnn.requisitionId = r.id;
      existingAnn.title = data.title;
      existingAnn.body = data.body;
      existingAnn.jobMeta = data.jobMeta;
      existingAnn.recruitmentStatus = normReqSt;
      if (normReqSt === 'Closed' || normReqSt === 'Canceled') {
        if (!existingAnn.manuallyUnarchived) {
          existingAnn.archived = true;
          existingAnn.pinned = false;
          if (!existingAnn.archivedAt) existingAnn.archivedAt = nowMs();
        }
      } else if (existingAnn.archived && !existingAnn.manuallyArchived) {
        existingAnn.archived = false;
        delete existingAnn.archivedAt;
      }
      existingAnn.updatedAt = nowMs();
      r.announcementId = existingAnn.id;
      return existingAnn;
    }
    if (onlySyncExisting || r.status !== 'Open') return null;
    var ann = {
      id: uid('ann'),
      pinned: true,
      type: 'job-opening',
      requisitionId: r.id,
      recruitmentStatus: normReqSt,
      category: 'RecruitCaster',
      title: data.title,
      body: data.body,
      jobMeta: data.jobMeta,
      author: getActiveEmployee().name + ' · RecruitCaster',
      dateKey: Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone),
      updatedAt: nowMs()
    };
    dispatchAnnouncementMentions(s, ann, []);
    s.announcements.unshift(ann);
    r.announcementId = ann.id;
    return ann;
  }

  function syncRequisitionOpenings(reqId, stateOverride) {
    var isMutationSync = !stateOverride;
    var s = stateOverride || getState();
    var reqs = Array.isArray(s.requisitions) ? s.requisitions : [];
    var cands = Array.isArray(s.candidates) ? s.candidates : [];
    var anns = Array.isArray(s.announcements) ? s.announcements : [];
    var reqIdSet = {};
    reqs.forEach(function (r) { if (r && r.id) reqIdSet[r.id] = true; });
    // Auto-link candidates whose reqId is missing or orphaned when client + workflow clearly match a requisition
    cands.forEach(function (c) {
      if (!c) return;
      if (c.reqId && reqIdSet[c.reqId]) return;
      var cCl = String(c.client || (c.contract && c.contract.client) || '').trim().toLowerCase();
      var cWf = String(c.workflow || (c.contract && c.contract.workflowName) || '').trim().toLowerCase();
      if (!cWf || cWf === 'general' || cCl === 'general pool') return;
      var matched = reqs.filter(function (r) {
        if (!r || normalizeRequisitionStatus(r.status) === 'Canceled') return false;
        var rCl = String(r.client || '').trim().toLowerCase();
        var rWf = String(r.assignedWorkflow || r.title || '').trim().toLowerCase();
        var rTitle = String(r.title || '').trim().toLowerCase();
        var clOk = !cCl || rCl === cCl;
        var wfOk = rWf === cWf || rTitle === cWf;
        return clOk && wfOk;
      }).sort(function (a, b) {
        var ao = normalizeRequisitionStatus(a.status) === 'Open' ? 0 : 1;
        var bo = normalizeRequisitionStatus(b.status) === 'Open' ? 0 : 1;
        return ao - bo;
      })[0];
      if (matched) {
        c.reqId = matched.id;
        c.client = String(matched.client || c.client || '').trim();
        if (matched.assignedWorkflow) c.workflow = String(matched.assignedWorkflow).trim();
        if (isMutationSync) markCandidateDirty(c);
      }
    });
    reqs.forEach(function (r) {
      if (!r || (reqId && r.id !== reqId)) return;
      if (!r.jobDescriptionName && r.resumeAttachmentName) r.jobDescriptionName = r.resumeAttachmentName;
      if (!r.jobDescriptionData && r.resumeAttachmentData) r.jobDescriptionData = r.resumeAttachmentData;
      var prevSt = normalizeRequisitionStatus(r.status);
      var prevHired = Number(r.hiredCount || 0);
      var prevRem = r.remainingOpenings !== undefined ? Number(r.remainingOpenings) : null;
      r.status = prevSt;
      var hiredCount = cands.filter(function (c) { return c && c.reqId === r.id && (c.stage === 'Hired' || c.stage === 'Onboarding' || Boolean(c.linkedEmployeeId)); }).length;
      var totalOpenings = Math.max(1, Number(r.openings || 1));
      var remainingOpenings = Math.max(0, totalOpenings - hiredCount);
      r.hiredCount = hiredCount;
      r.remainingOpenings = remainingOpenings;
      if (r.status !== 'Canceled') {
        if (remainingOpenings === 0 && !r.manuallyReopened) {
          r.status = 'Closed';
          if (!r.autoClosedAt) r.autoClosedAt = nowMs();
        } else if (r.status === 'Closed' && r.autoClosedAt) {
          r.status = 'Open';
          delete r.autoClosedAt;
        }
      }
      var reqChanged = prevSt !== r.status || prevHired !== hiredCount || prevRem !== remainingOpenings;
      if (reqChanged && isMutationSync) {
        r.updatedAt = nowMs();
        markRequisitionDirty(r);
      }
      var linkedAnn = anns.find(function (a) {
        if (!a) return false;
        if (a.requisitionId === r.id || (a.id && r.announcementId && a.id === r.announcementId) || (a.jobMeta && a.jobMeta.reqId === r.id)) return true;
        if ((a.category === 'RecruitCaster' || a.type === 'job-opening') && a.jobMeta && !a.requisitionId) {
          return String(a.jobMeta.client || '').trim().toLowerCase() === String(r.client || '').trim().toLowerCase() &&
            String(a.jobMeta.workflow || a.jobMeta.title || '').trim().toLowerCase() === String(r.assignedWorkflow || r.title || '').trim().toLowerCase();
        }
        return false;
      }) || null;
      if (linkedAnn) {
        linkedAnn.requisitionId = r.id;
        r.announcementId = linkedAnn.id;
        var prevAnnHired = Number((linkedAnn.jobMeta && linkedAnn.jobMeta.hiredCount) || 0);
        var prevAnnRem = linkedAnn.jobMeta && linkedAnn.jobMeta.remainingOpenings !== undefined ? Number(linkedAnn.jobMeta.remainingOpenings) : null;
        var prevAnnStatus = linkedAnn.recruitmentStatus || (linkedAnn.jobMeta && linkedAnn.jobMeta.status) || '';
        linkedAnn.recruitmentStatus = r.status;
        linkedAnn.jobMeta = Object.assign({}, linkedAnn.jobMeta || {}, {
          reqId: r.id,
          title: r.title,
          client: r.client,
          workflow: r.assignedWorkflow || '',
          openings: totalOpenings,
          hiredCount: hiredCount,
          remainingOpenings: remainingOpenings,
          status: r.status
        });
        var syncedAnnData = buildRequisitionAnnouncementData(r, s);
        if (typeof linkedAnn.body === 'string' && /•\s*Openings:/i.test(linkedAnn.body)) {
          var nextOpenBullet = hiredCount > 0
            ? ('• Openings: ' + remainingOpenings + ' remaining of ' + totalOpenings + ' seat(s) (' + hiredCount + ' hired) ')
            : ('• Openings: ' + totalOpenings + ' seat(s) ');
          var replacedBody = linkedAnn.body.replace(/•\s*Openings:[^\n|]*/i, nextOpenBullet);
          if (replacedBody !== linkedAnn.body) linkedAnn.body = replacedBody;
        } else if (!linkedAnn.body) {
          linkedAnn.body = syncedAnnData.body;
        }
        if (r.status === 'Closed' || r.status === 'Canceled') {
          if (!linkedAnn.manuallyUnarchived) {
            linkedAnn.archived = true;
            linkedAnn.pinned = false;
            if (!linkedAnn.archivedAt) linkedAnn.archivedAt = nowMs();
          }
        } else if (linkedAnn.archived && !linkedAnn.manuallyArchived) {
          linkedAnn.archived = false;
          delete linkedAnn.archivedAt;
        }
        if (prevAnnHired !== hiredCount || prevAnnRem !== remainingOpenings || prevAnnStatus !== r.status) {
          linkedAnn.updatedAt = nowMs();
        }
      }
    });
    return reqs;
  }

  function addRequisition(payload) {
    var s = getState();
    s.requisitions = s.requisitions || [];
    var allowedSkills = ['Non-Voice', 'Voice', 'Hybrid'];
    var skill = allowedSkills.indexOf(payload.skillset) !== -1 ? payload.skillset : 'Non-Voice';
    var jdName = String(payload.jobDescriptionName || payload.resumeAttachmentName || '').trim();
    var jdData = payload.jobDescriptionData || payload.resumeAttachmentData || '';
    var reqStatus = normalizeRequisitionStatus(payload.status || 'Open');
    var r = {
      id: uid('req'),
      title: (payload.title || '').trim(),
      department: payload.department || 'Delivery',
      client: payload.client || 'iPermit',
      assignedWorkflow: String(payload.assignedWorkflow || '').trim(),
      location: payload.location || 'Iloilo, PH',
      openings: Number(payload.openings) || 1,
      skillset: skill,
      salaryOffered: Number(payload.salaryOffered) || 32000,
      includeInternetStipend: !!payload.includeInternetStipend,
      internetStipendAmount: payload.includeInternetStipend ? (Number(payload.internetStipendAmount) || 1500) : 0,
      jobDescriptionName: jdName,
      jobDescriptionData: jdData,
      jobDescriptionSummary: String(payload.jobDescriptionSummary || '').trim(),
      resumeAttachmentName: jdName,
      resumeAttachmentData: jdData,
      status: reqStatus,
      hiringManager: payload.hiringManager || getActiveEmployee().name,
      updatedAt: nowMs()
    };
    if (!r.title) return null;
    if (Array.isArray(s.deletedRequisitionIds)) {
      s.deletedRequisitionIds = s.deletedRequisitionIds.filter(function (id) { return id !== r.id; });
    }
    markRequisitionDirty(r);
    s.requisitions.unshift(r);
    syncRequisitionOpenings(r.id);
    if (r.status === 'Open' && !payload.skipAnnouncement) {
      createOrSyncRequisitionAnnouncement(s, r, false);
    }
    emitAction('addRequisition', r.title);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return r;
  }

  function updateRequisition(reqId, patch) {
    var s = getState();
    var r = (s.requisitions || []).find(function (item) { return item.id === reqId; });
    if (!r || !patch) return null;
    var prevStatus = normalizeRequisitionStatus(r.status);
    var allowedSkills = ['Non-Voice', 'Voice', 'Hybrid'];
    if (patch.title !== undefined && String(patch.title).trim()) r.title = String(patch.title).trim();
    if (patch.department !== undefined) r.department = String(patch.department || 'Delivery').trim();
    if (patch.client !== undefined) r.client = String(patch.client || 'iPermit').trim();
    if (patch.assignedWorkflow !== undefined) r.assignedWorkflow = String(patch.assignedWorkflow || '').trim();
    if (patch.location !== undefined) r.location = String(patch.location || '').trim();
    if (patch.openings !== undefined) r.openings = Math.max(1, Number(patch.openings) || 1);
    if (patch.skillset !== undefined) r.skillset = allowedSkills.indexOf(patch.skillset) !== -1 ? patch.skillset : 'Non-Voice';
    if (patch.salaryOffered !== undefined) r.salaryOffered = Math.max(0, Number(patch.salaryOffered) || 0);
    if (patch.includeInternetStipend !== undefined) r.includeInternetStipend = !!patch.includeInternetStipend;
    if (patch.internetStipendAmount !== undefined) r.internetStipendAmount = Math.max(0, Number(patch.internetStipendAmount) || 0);
    if (patch.jobDescriptionName !== undefined || patch.resumeAttachmentName !== undefined) {
      var updJdName = String(patch.jobDescriptionName !== undefined ? patch.jobDescriptionName : patch.resumeAttachmentName || '').trim();
      r.jobDescriptionName = updJdName;
      r.resumeAttachmentName = updJdName;
    }
    if (patch.jobDescriptionData !== undefined || patch.resumeAttachmentData !== undefined) {
      var updJdData = patch.jobDescriptionData !== undefined ? patch.jobDescriptionData : (patch.resumeAttachmentData || '');
      r.jobDescriptionData = updJdData;
      r.resumeAttachmentData = updJdData;
    }
    if (patch.jobDescriptionSummary !== undefined) r.jobDescriptionSummary = String(patch.jobDescriptionSummary || '').trim();
    if (patch.status !== undefined) {
      r.status = normalizeRequisitionStatus(patch.status);
      if (r.status === 'Open') {
        if (prevStatus !== 'Open') {
          r.manuallyReopened = true;
          r.autoClosedAt = null;
          var hiredNow = (s.candidates || []).filter(function (c) { return c && c.reqId === r.id && (c.stage === 'Hired' || c.stage === 'Onboarding' || Boolean(c.linkedEmployeeId)); }).length;
          if (Math.max(1, Number(r.openings || 1)) <= hiredNow) {
            r.openings = hiredNow + 1;
          }
        }
      } else if (r.status === 'Closed' || r.status === 'Canceled') {
        r.manuallyReopened = false;
        r.autoClosedAt = null;
      }
    }
    r.updatedAt = nowMs();
    syncRequisitionOpenings(r.id);
    syncCandidateTrainingArchives(s);
    if (r.status === 'Open' && prevStatus !== 'Open' && !patch.skipAnnouncement) {
      createOrSyncRequisitionAnnouncement(s, r, false);
    } else {
      createOrSyncRequisitionAnnouncement(s, r, true);
    }
    emitAction('updateRequisition', r.title);
    markRequisitionDirty(r);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return r;
  }

  function deleteRequisition(reqId) {
    var s = getState();
    var before = (s.requisitions || []).length;
    s.requisitions = (s.requisitions || []).filter(function (r) { return r.id !== reqId; });
    if (s.requisitions.length === before) return false;
    s.deletedRequisitionIds = Array.isArray(s.deletedRequisitionIds) ? s.deletedRequisitionIds : [];
    if (s.deletedRequisitionIds.indexOf(reqId) === -1) s.deletedRequisitionIds.push(reqId);
    if (pendingDeletedRequisitionIds.indexOf(reqId) === -1) pendingDeletedRequisitionIds.push(reqId);
    delete dirtyRequisitionIds[reqId];
    emitAction('deleteRequisition', reqId);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return true;
  }

  function moveCrmDealStage(dealId, stage) {
    var s = getState();
    var deal = (s.crmDeals || []).find(function (d) { return d.id === dealId; });
    if (!deal) return;
    deal.stage = stage;
    emitAction('crmMove', deal.title + ' -> ' + stage);
    notifyListeners();
  }

  function addCrmDeal(payload) {
    var s = getState();
    s.crmDeals = s.crmDeals || [];
    var deal = {
      id: uid('deal'),
      title: (payload.title || '').trim(),
      client: (payload.client || '').trim() || 'New Client',
      value: Number(payload.value) || 0,
      stage: payload.stage || (s.crmStages && s.crmStages[0]) || 'Lead In',
      closeDate: payload.closeDate || Solari.Time.shiftDateKey(Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone), 14),
      owner: payload.owner || getActiveEmployee().name,
      activity: payload.activity || 'Scheduled · Initial outreach'
    };
    if (!deal.title) return null;
    s.crmDeals.unshift(deal);
    emitAction('crmAddDeal', deal.title);
    notifyListeners();
    return deal;
  }

  function addCrmStage(stageName) {
    var s = getState();
    s.crmStages = s.crmStages || ['Lead In', 'Contact Made', 'Proposal Sent', 'Negotiation', 'Won', 'Lost'];
    var clean = (stageName || '').trim();
    if (!clean || s.crmStages.indexOf(clean) !== -1) return false;
    s.crmStages.push(clean);
    notifyListeners();
    return true;
  }

  function generateNextWoNumber(dependability, status) {
    var s = getState();
    var depMap = {
      'Core Dedicated': 'COR',
      'Flexible': 'FLX',
      'Project Fixed-Term': 'PRJ',
      'Standard': 'STD'
    };
    var stMap = {
      'Draft': 'DRF',
      'Pending Approval': 'PND',
      'Pending Client Signature': 'PND',
      'Executed': 'EXE'
    };
    var dCode = depMap[dependability] || 'STD';
    var sCode = stMap[status] || 'DRF';
    var nextSeq = String((s.workorders || []).length + 1).padStart(3, '0');
    return 'WO-' + dCode + '-' + sCode + '-' + nextSeq;
  }

  function buildWorkorderDraftFromWorkflow(wfId) {
    var s = getState();
    var wf = getProjectById(wfId);
    if (!wf) return null;
    var clientList = getClients ? getClients() : (Solari.Data.CLIENTS || []);
    var clientObj = clientList.find(function (c) { return c && c.name === wf.client; }) || {};
    var assignedCount = (s.employees || []).filter(function (e) {
      return e && e.status !== 'Terminated' && e.status !== 'Revoked' &&
        Array.isArray(e.assignedWorkflows) && e.assignedWorkflows.indexOf(wf.id) !== -1;
    }).length;
    var ftes = Math.max(1, Number(wf.contractedFtes || 0) || assignedCount || 1);
    var rate = wf.defaultBillable === false ? 0 : Number(wf.rate || clientObj.defaultRate || 11);
    var wfKey = String((wf.id || '') + ' ' + (wf.name || '')).toLowerCase();
    var kpis = [
      { metric: 'Quality / QA Accuracy', target: '>= 95%', frequency: 'Monthly', weight: 40 },
      { metric: 'SLA Production Target', target: '100% Daily Queue', frequency: 'Weekly', weight: 30 },
      { metric: 'Schedule Adherence & Attendance', target: '>= 95%', frequency: 'Monthly', weight: 30 }
    ];
    if (wfKey.indexOf('invoic') !== -1) {
      kpis = [
        { metric: 'Invoice Accuracy Rate', target: '>= 99%', frequency: 'Weekly', weight: 40 },
        { metric: 'Turnaround Time (TAT)', target: '<= 24 hrs', frequency: 'Daily', weight: 35 },
        { metric: 'Daily EOD Reporting Compliance', target: '100%', frequency: 'Daily', weight: 25 }
      ];
    } else if (wfKey.indexOf('inspection') !== -1) {
      kpis = [
        { metric: 'Scheduling Accuracy', target: '>= 98%', frequency: 'Weekly', weight: 40 },
        { metric: 'Queue Turnaround Time', target: '<= 24 hrs', frequency: 'Daily', weight: 35 },
        { metric: 'QA Score', target: '>= 95%', frequency: 'Monthly', weight: 25 }
      ];
    } else if (wfKey.indexOf('permit') !== -1 || wfKey.indexOf('audit') !== -1 || wfKey.indexOf('mail') !== -1) {
      kpis = [
        { metric: 'Submission / Audit Accuracy', target: '>= 98%', frequency: 'Weekly', weight: 40 },
        { metric: 'Cycle Time SLA', target: '<= 48 hrs', frequency: 'Weekly', weight: 30 },
        { metric: 'QA Score', target: '>= 95%', frequency: 'Monthly', weight: 30 }
      ];
    }
    return {
      wfId: wf.id,
      clientName: wf.client || 'iPermit',
      workflowName: wf.name || 'Operations Workflow',
      ftes: ftes,
      rate: rate,
      billingContact: clientObj.billingContact || '',
      signatoryName: clientObj.accountOwner || 'Client Authorized Signatory',
      signatoryTitle: 'VP of Operations',
      deliveryCenter: 'Philippines (Iloilo Hub)',
      kpis: kpis
    };
  }

  function addWorkorder(payload) {
    var s = getState();
    s.workorders = s.workorders || [];
    var dep = payload.dependability || 'Core Dedicated';
    var woStatus = payload.status || 'Pending Client Signature';
    var woNum = String(payload.woNumber || generateNextWoNumber(dep, woStatus));
    var wo = {
      id: uid('wo'),
      woNumber: woNum,
      dependability: dep,
      dependentOnWoId: payload.dependentOnWoId || '',
      sourceWorkflowId: payload.sourceWorkflowId || '',
      headerTitle: 'Work Order # ' + woNum + '  |  ' + (payload.companyName || 'Solari Staffing') + ' & ' + (payload.clientName || 'Client'),
      date: payload.date || Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone),
      clientName: payload.clientName || 'Client',
      companyName: payload.companyName || 'Solari Staffing',
      incorporatedInto: payload.incorporatedInto || 'That MASTER SERVICE AGREEMENT for DEDICATED STAFF ("Agreement") between the parties',
      originalContractDated: payload.originalContractDated || 'March 14, 2024',
      deliveryCenter: payload.deliveryCenter || 'Philippines',
      revokesNote: payload.revokesNote || ('WO # ' + woNum),
      workflowsIntro: 'Solari Staffing shall execute the following Client workorders, as agent for and on behalf of client, under its existing contract with Client as referenced above. These workflows shall be:',
      workflows: payload.workflows || [],
      kpis: Array.isArray(payload.kpis) ? payload.kpis : [],
      billingContact: payload.billingContact || '',
      signatoryName: payload.signatoryName || payload.executionClientRep || '',
      signatoryTitle: payload.signatoryTitle || '',
      penalties: payload.penalties || 'Standard 30-day SLA remediation notice applies.',
      staffIntro: 'We\'ll provide the following staff with the following skills, and rates:',
      staffRows: payload.staffRows || [],
      termsCompliance: payload.termsCompliance || '• Comply with applicable client data privacy and security policies.',
      termsNotAuthorized: payload.termsNotAuthorized || 'N/A',
      termsSchedule: payload.termsSchedule || '• Operations schedule mutually agreed between Client and Solari.',
      termsSuperseding: 'When in conflict, the contract shall always precede this Work Order.',
      termsMisc: 'Work order # is auto-generated from dependability tier and lifecycle status.',
      executionCompanyRep: payload.executionCompanyRep || getActiveEmployee().name,
      executionCompanySigned: payload.executionCompanySigned || (getActiveEmployee().name + ' (Signed)'),
      executionCompanyDate: payload.date || Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone),
      executionClientRep: payload.executionClientRep || 'Client Authorized Representative',
      executionClientSigned: woStatus === 'Executed' ? ((payload.signatoryName || payload.executionClientRep || 'Client') + ' (Signed)') : '',
      executionClientDate: woStatus === 'Executed' ? (payload.date || Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone)) : '',
      status: woStatus
    };
    s.workorders.unshift(wo);
    emitAction('addWorkorder', 'WO #' + woNum + ' (' + wo.clientName + ')');
    notifyListeners();
    return wo;
  }

  function deleteWorkorder(woId) {
    var s = getState();
    var before = (s.workorders || []).length;
    s.workorders = (s.workorders || []).filter(function (w) { return w.id !== woId; });
    if (s.workorders.length === before) return false;
    emitAction('deleteWorkorder', woId);
    notifyListeners();
    return true;
  }

  function requestScheduleSwap(payload) {
    var s = getState();
    s.scheduleSwaps = s.scheduleSwaps || [];
    var reqEmp = s.employees.find(function (e) { return e.id === (payload.employeeId || getActiveEmployee().id); }) || getActiveEmployee();
    var targetEmp = payload.targetEmployeeId ? s.employees.find(function (e) { return e.id === payload.targetEmployeeId; }) : null;
    var sw = {
      id: uid('swap'),
      scheduleId: payload.scheduleId || '',
      dateKey: payload.dateKey || Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone),
      employeeId: reqEmp.id,
      employeeName: reqEmp.name,
      type: payload.type === 'Swap' ? 'Swap' : 'Coverage',
      targetEmployeeId: targetEmp ? targetEmp.id : '',
      targetEmployeeName: targetEmp ? targetEmp.name : 'Open Pool',
      reason: (payload.reason || '').trim() || 'Shift coverage request',
      status: 'Pending',
      createdAt: nowMs()
    };
    s.scheduleSwaps.unshift(sw);
    emitAction('requestScheduleSwap', sw.employeeName + ' (' + sw.type + ' · ' + sw.dateKey + ')');
    notifyListeners();
    return sw;
  }

  function updateScheduleSwapStatus(swapId, status) {
    var s = getState();
    var sw = (s.scheduleSwaps || []).find(function (x) { return x.id === swapId; });
    if (!sw) return null;
    sw.status = status;
    if (status === 'Approved') {
      var sched = (s.schedules || []).find(function (sc) {
        return (sw.scheduleId && sc.id === sw.scheduleId) || (sc.employeeId === sw.employeeId && sc.dateKey === sw.dateKey);
      });
      if (sched && sw.targetEmployeeId) {
        var peerSched = sw.type === 'Swap'
          ? (s.schedules || []).find(function (sc) { return sc.employeeId === sw.targetEmployeeId && sc.dateKey === sw.dateKey; })
          : null;
        if (peerSched) {
          peerSched.employeeId = sw.employeeId;
        }
        sched.employeeId = sw.targetEmployeeId;
      }
    }
    emitAction('updateScheduleSwap', sw.employeeName + ' -> ' + status);
    notifyListeners();
    return sw;
  }

  function addManualShiftBatch(employeeId, dates, options) {
    var list = Array.isArray(dates) ? dates.filter(Boolean) : [];
    var created = [];
    var s = getState();
    var tz = (options && options.timezone) || s.selectedTimezone;
    list.forEach(function (dateKey) {
      var startMs = Solari.Time.zonedDateTimeToMs(dateKey, (options && options.startTime) || '09:00', tz);
      var endMs = Solari.Time.zonedDateTimeToMs(dateKey, (options && options.endTime) || '17:30', tz);
      if (endMs <= startMs) endMs += 86400000;
      var sh = addManualShift(employeeId, {
        timezone: tz,
        clockInMs: startMs,
        clockOutMs: endMs,
        projectId: options && options.projectId,
        unpaidBreakMinutes: options && options.unpaidBreakMinutes,
        billable: options && options.billable,
        note: (options && options.note) || ''
      });
      if (sh) created.push(sh);
    });
    return created;
  }

  function recordSimAttempt(payload) {
    var s = getState();
    s.simAttempts = Array.isArray(s.simAttempts) ? s.simAttempts : [];
    var active = getActiveEmployee();
    var p = payload || {};
    var rec = {
      id: uid('sim'),
      employeeId: p.employeeId || active.id,
      employeeName: p.employeeName || active.name,
      employeeEmail: p.employeeEmail || active.email || '',
      scenarioId: String(p.scenarioId || ''),
      scenarioCode: String(p.scenarioCode || ''),
      scenarioTitle: String(p.scenarioTitle || ''),
      mode: String(p.mode || 'guided'),
      score: Math.max(0, Math.min(100, Number(p.score) || 0)),
      criticalCount: Number(p.criticalCount) || 0,
      passed: Boolean(p.passed),
      needsCoaching: p.needsCoaching !== undefined ? Boolean(p.needsCoaching) : !Boolean(p.passed),
      passedCount: Number(p.passedCount) || 0,
      totalApplicable: Number(p.totalApplicable) || 0,
      at: nowMs()
    };
    s.simAttempts.unshift(rec);
    s.simAttempts = s.simAttempts.slice(0, 100);
    emitAction('recordSimAttempt', rec.scenarioCode + ' -> ' + rec.score + '%');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return rec;
  }

  function clearSimAttempts() {
    var s = getState();
    s.simAttempts = [];
    emitAction('clearSimAttempts', 'Reset FI02 simulation attempts');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
  }

  function computeFiFollowUpMeta(disposition, tags, explicitDueDate, tz) {
    var disp = String(disposition || '').trim();
    var tagList = Array.isArray(tags) ? tags : [];
    var metaSrc = (Solari.Fi02Data && Array.isArray(Solari.Fi02Data.FI_DISPOSITIONS)) ? Solari.Fi02Data.FI_DISPOSITIONS : [];
    var tagSrc = (Solari.Fi02Data && Array.isArray(Solari.Fi02Data.FI_TAGS)) ? Solari.Fi02Data.FI_TAGS : [];
    var dispObj = metaSrc.find(function (d) { return d && d.value === disp; });
    var maxDays = dispObj && dispObj.triggersFollowUp ? Number(dispObj.defaultFollowUpDays || 2) : 0;
    var reasons = [];
    if (dispObj && dispObj.triggersFollowUp) reasons.push(disp);
    tagList.forEach(function (tg) {
      var found = tagSrc.find(function (t) { return t && (t.id === tg || t.label === tg); });
      if (found && found.triggersFollowUp) {
        reasons.push(found.label || tg);
        var fd = Number(found.defaultFollowUpDays || 2);
        if (fd > maxDays) maxDays = fd;
      } else if (/f\/u|follow|future date|callback|hers|ladder|og|pending|hold|waiting|unresponsive|high priority/i.test(String(tg))) {
        reasons.push(String(tg));
        if (!maxDays) maxDays = /future date/i.test(String(tg)) ? 7 : 2;
      }
    });
    var manualDue = String(explicitDueDate || '').trim();
    var needs = Boolean(reasons.length > 0 || manualDue);
    var dueDate = manualDue;
    if (needs && !dueDate) {
      var todayPt = Solari.Time.getDateKeyInZone(nowMs(), tz || 'America/Los_Angeles');
      dueDate = Solari.Time.shiftDateKey(todayPt, maxDays > 0 ? maxDays : 2);
    }
    return {
      needsFollowUp: needs,
      followUpDueDate: needs ? dueDate : '',
      followUpReason: reasons.join(' · ')
    };
  }

  function addWorkspaceLog(payload, opts) {
    var s = getState();
    s.workspaceLogs = s.workspaceLogs || [];
    var active = getActiveEmployee();
    var p = payload || {};
    var now = nowMs();
    var hSec = Math.max(0, Number(p.handlingSec) || 0);
    var completedAt = Number(p.completedAt) || now;
    var startedAt = Number(p.startedAt) || (completedAt - hSec * 1000);
    if (!hSec && completedAt > startedAt) hSec = Math.round((completedAt - startedAt) / 1000);
    var proj = getProjectById(p.workflowId || 'ipermit-permit-application');
    var jobRef = String(p.jobNumber || p.caseNumber || '').trim();
    var dispVal = String(p.disposition || p.status || 'Completed').trim();
    var tagsArr = Array.isArray(p.tags) ? p.tags.map(function (t) { return String(t || '').trim(); }).filter(Boolean) : [];
    var lockedDateKey = Solari.Time.getDateKeyInZone(now, 'America/Los_Angeles');
    var fuMeta = (p.workflowId === 'ipermit-final-inspection')
      ? computeFiFollowUpMeta(dispVal, tagsArr, p.followUpDueDate, 'America/Los_Angeles')
      : { needsFollowUp: false, followUpDueDate: '', followUpReason: '' };
    var item = {
      id: uid('ws'),
      instanceId: String(p.instanceId || ('inst-' + uid('mc').slice(3))),
      employeeId: p.employeeId || active.id,
      employeeName: active.name,
      agentEmail: (active && active.email) || '',
      clientName: (proj && proj.client) || 'iPermit',
      workflowId: p.workflowId || 'ipermit-permit-application',
      workflowName: (proj && proj.name) || 'Workflow',
      subWorkflow: String(p.subWorkflow || '').trim(),
      fiTrack: String(p.fiTrack || '').trim(),
      company: String(p.company || '').trim(),
      numberOfCalls: Math.max(0, Number(p.numberOfCalls) || 0),
      textlineSent: Boolean(p.textlineSent),
      queueJobId: String(p.queueJobId || '').trim(),
      lockedDate: lockedDateKey,
      caseNumber: jobRef,
      jobNumber: jobRef,
      address: String(p.address || '').trim(),
      phoneNumber: String(p.phoneNumber || '').trim(),
      contractorCode: String(p.contractorCode || '').trim(),
      email: String(p.email || '').trim(),
      preferredDate: String(p.preferredDate || '').trim(),
      backupDate: String(p.backupDate || '').trim(),
      homeownerName: String(p.homeownerName || '').trim(),
      ladder: String(p.ladder || '').trim(),
      systemLocation: String(p.systemLocation || '').trim(),
      gateCode: String(p.gateCode || '').trim(),
      inspectorRequired: String(p.inspectorRequired || '').trim(),
      guidebookAlertsCount: Math.max(0, Number(p.guidebookAlertsCount) || 0),
      guidebookAlertsAcknowledged: Boolean(p.guidebookAlertsAcknowledged),
      guidebookAlertSummary: Array.isArray(p.guidebookAlertSummary) ? p.guidebookAlertSummary.slice(0, 6) : [],
      permitNumber: String(p.permitNumber || '').trim(),
      permitStatus: String(p.permitStatus || '').trim(),
      scopeOfWork: String(p.scopeOfWork || '').trim(),
      sitePlanGenerated: Boolean(p.sitePlanGenerated),
      jobSource: String(p.jobSource || '').trim(),
      inspectionType: String(p.inspectionType || '').trim(),
      schedulingChannel: String(p.schedulingChannel || '').trim(),
      confirmationMethod: String(p.confirmationMethod || 'TEXT CONF - PHONE NUMBER').trim(),
      summaryTemplate: String(p.summaryTemplate || '').trim(),
      summaryNotes: String(p.summaryNotes || '').trim(),
      municipality: String(p.municipality || '').trim(),
      status: dispVal,
      disposition: dispVal,
      tags: tagsArr,
      needsFollowUp: typeof p.needsFollowUp === 'boolean' ? p.needsFollowUp : fuMeta.needsFollowUp,
      followUpDueDate: String(p.followUpDueDate || fuMeta.followUpDueDate || '').trim(),
      followUpReason: String(p.followUpReason || fuMeta.followUpReason || '').trim(),
      followUpResolved: Boolean(p.followUpResolved),
      followUpResolvedAt: Number(p.followUpResolvedAt) || 0,
      followUpResolvedBy: String(p.followUpResolvedBy || ''),
      proofUploaded: Boolean(p.proofUploaded),
      callLogVerified: Boolean(p.callLogVerified),
      externalNotesDone: Boolean(p.externalNotesDone),
      homeownerNotified: Boolean(p.homeownerNotified),
      notes: String(p.notes || '').trim(),
      checklistDone: Number(p.checklistDone) || 4,
      handlingSec: hSec,
      startedAt: startedAt,
      completedAt: completedAt,
      createdAt: now,
      updatedAt: now
    };
    if (!item.caseNumber) return null;
    s.workspaceLogs.unshift(item);
    dirtyWorkspaceLogIds[item.id] = item.updatedAt;
    if (item.workflowId === 'ipermit-final-inspection' && item.caseNumber && item.caseNumber.toUpperCase() !== 'NA') {
      removeCompletedFromFiOutboundQueue(s, item.queueJobId || '', item.caseNumber);
    }
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: active.id,
      action: 'Workspace Item Logged',
      detail: item.caseNumber + ' (' + ((proj && proj.name) || item.workflowId) + ' · ' + item.status + (item.needsFollowUp ? (' · Follow-Up ' + (item.followUpDueDate || 'Flagged')) : '') + ')',
      actor: active.name,
      at: now
    });
    emitAction('workspaceLog', item.caseNumber);
    if (!(opts && opts.skipPush)) {
      notifyListeners();
      if (isCloudSyncEnabled()) pushStateToCloud();
    }
    return item;
  }

  function updateWorkspaceLogStatus(logId, statusOrPatch) {
    var s = getState();
    var item = (s.workspaceLogs || []).find(function (l) { return l.id === logId; });
    if (!item) return null;
    if (statusOrPatch && typeof statusOrPatch === 'object') {
      if (statusOrPatch.status !== undefined) item.status = String(statusOrPatch.status).trim();
      if (statusOrPatch.notes !== undefined) item.notes = String(statusOrPatch.notes).trim();
      if (statusOrPatch.municipality !== undefined) item.municipality = String(statusOrPatch.municipality).trim();
    } else {
      item.status = statusOrPatch;
    }
    item.updatedAt = nowMs();
    dirtyWorkspaceLogIds[item.id] = item.updatedAt;
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return item;
  }

  function updateWorkspaceLog(logId, patch) {
    var s = getState();
    var item = (s.workspaceLogs || []).find(function (l) { return l && l.id === logId; });
    if (!item) return null;
    var p = patch || {};
    var origLockedDate = item.lockedDate || Solari.Time.getDateKeyInZone(item.createdAt || nowMs(), 'America/Los_Angeles');
    var origEmployeeId = item.employeeId;
    var fields = ['address', 'phoneNumber', 'contractorCode', 'email', 'preferredDate', 'backupDate', 'homeownerName', 'ladder', 'systemLocation', 'gateCode', 'inspectorRequired', 'permitNumber', 'permitStatus', 'scopeOfWork', 'jobSource', 'inspectionType', 'schedulingChannel', 'confirmationMethod', 'summaryTemplate', 'summaryNotes', 'municipality', 'notes'];
    fields.forEach(function (k) {
      if (p[k] !== undefined) item[k] = String(p[k] || '').trim();
    });
    if (p.sitePlanGenerated !== undefined) item.sitePlanGenerated = Boolean(p.sitePlanGenerated);
    if (p.guidebookAlertsCount !== undefined) item.guidebookAlertsCount = Math.max(0, Number(p.guidebookAlertsCount) || 0);
    if (p.guidebookAlertsAcknowledged !== undefined) item.guidebookAlertsAcknowledged = Boolean(p.guidebookAlertsAcknowledged);
    if (Array.isArray(p.guidebookAlertSummary)) item.guidebookAlertSummary = p.guidebookAlertSummary.slice(0, 6);
    if (p.jobNumber !== undefined || p.caseNumber !== undefined) {
      var ref = String(p.jobNumber || p.caseNumber || item.caseNumber || '').trim();
      if (ref) {
        item.caseNumber = ref;
        item.jobNumber = ref;
      }
    }
    if (p.disposition !== undefined || p.status !== undefined) {
      var dVal = String(p.disposition || p.status || item.status || '').trim();
      if (dVal) {
        item.disposition = dVal;
        item.status = dVal;
      }
    }
    if (Array.isArray(p.tags)) {
      item.tags = p.tags.map(function (t) { return String(t || '').trim(); }).filter(Boolean);
    }
    ['proofUploaded', 'callLogVerified', 'externalNotesDone', 'homeownerNotified'].forEach(function (bk) {
      if (p[bk] !== undefined) item[bk] = Boolean(p[bk]);
    });
    if (Number(p.handlingSec) > 0) item.handlingSec = Number(p.handlingSec);
    if (item.workflowId === 'ipermit-final-inspection') {
      var fu = computeFiFollowUpMeta(item.disposition || item.status, item.tags, p.followUpDueDate !== undefined ? p.followUpDueDate : item.followUpDueDate, 'America/Los_Angeles');
      item.needsFollowUp = typeof p.needsFollowUp === 'boolean' ? p.needsFollowUp : fu.needsFollowUp;
      item.followUpDueDate = fu.followUpDueDate || (p.followUpDueDate ? String(p.followUpDueDate).trim() : '');
      item.followUpReason = fu.followUpReason || item.followUpReason || '';
      if (p.followUpResolved !== undefined) {
        item.followUpResolved = Boolean(p.followUpResolved);
      } else if (['Final Scheduled', 'Rough Scheduled', 'Re Scheduled', 'Completed', 'Cancelled', 'Customer Declined', 'Cancelled / Exception'].indexOf(item.disposition) !== -1 && !item.needsFollowUp) {
        item.followUpResolved = true;
      } else if (item.needsFollowUp) {
        item.followUpResolved = false;
      }
    }
    if (origEmployeeId) item.employeeId = origEmployeeId;
    item.lockedDate = origLockedDate;
    item.updatedAt = nowMs();
    dirtyWorkspaceLogIds[item.id] = item.updatedAt;
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return item;
  }

  function resolveFiFollowUp(logId, note) {
    var s = getState();
    var item = (s.workspaceLogs || []).find(function (l) { return l && l.id === logId; });
    if (!item) return { ok: false, error: 'Job log not found.' };
    var active = getActiveEmployee();
    item.followUpResolved = true;
    item.followUpResolvedAt = nowMs();
    item.followUpResolvedBy = (active && active.name) || 'Agent';
    if (note) {
      item.notes = (item.notes ? (item.notes + ' · ') : '') + '[Follow-Up Resolved: ' + String(note).trim() + ']';
    }
    item.updatedAt = nowMs();
    dirtyWorkspaceLogIds[item.id] = item.updatedAt;
    emitAction('resolveFiFollowUp', item.caseNumber || item.id);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, item: item };
  }

  function getFiAirtableConfig() {
    var s = getState();
    var rawAt = (s.integrations && s.integrations.fiAirtable) || {};
    return {
      embedUrl: String(rawAt.embedUrl || '').trim(),
      customCities: Array.isArray(rawAt.customCities) ? rawAt.customCities.slice() : [],
      customContractors: Array.isArray(rawAt.customContractors) ? rawAt.customContractors.slice() : [],
      updatedAt: String(rawAt.updatedAt || '')
    };
  }

  function normalizeAirtableEmbedUrl(raw) {
    var v = String(raw || '').trim();
    if (!v) return '';
    if (v.toLowerCase().indexOf('https://') !== 0) return '';
    if (v.indexOf('airtable.com/') !== -1 && v.indexOf('airtable.com/embed/') === -1) {
      return v.replace('https://airtable.com/', 'https://airtable.com/embed/');
    }
    return v;
  }

  function setFiAirtableConfig(patch) {
    if (!(isSupervisorOrUp() || hasPermission('manage_integrations'))) {
      return { ok: false, error: 'Supervisor or Admin role required to configure Airtable integration.' };
    }
    var s = getState();
    s.integrations = s.integrations || {};
    var prev = getFiAirtableConfig();
    var p = patch || {};
    var nextUrl = prev.embedUrl;
    if (p.embedUrl !== undefined) {
      var rawU = String(p.embedUrl || '').trim();
      if (!rawU) {
        nextUrl = '';
      } else {
        var norm = normalizeAirtableEmbedUrl(rawU);
        if (!norm) return { ok: false, error: 'Please enter a valid https:// Airtable view URL.' };
        nextUrl = norm;
      }
    }
    s.integrations.fiAirtable = {
      embedUrl: nextUrl,
      customCities: Array.isArray(p.customCities) ? p.customCities : prev.customCities,
      customContractors: Array.isArray(p.customContractors) ? p.customContractors : prev.customContractors,
      updatedAt: new Date().toISOString()
    };
    save();
    emitAction('fiAirtableConfig', nextUrl ? 'Updated Airtable embed URL' : 'Updated Airtable Codebook');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud({ forceFull: true });
    return { ok: true, config: getFiAirtableConfig() };
  }

  function addFiCodebookEntry(kind, entry) {
    if (!(isSupervisorOrUp() || hasPermission('manage_integrations'))) {
      return { ok: false, error: 'Supervisor or Admin role required to add Codebook rules.' };
    }
    var cfg = getFiAirtableConfig();
    var e = entry || {};
    if (kind === 'contractor') {
      var cname = String(e.contractor || e.name || '').trim();
      if (!cname) return { ok: false, error: 'Contractor name is required.' };
      var nextCon = cfg.customContractors.filter(function (x) { return x && String(x.contractor || '').toLowerCase() !== cname.toLowerCase(); });
      nextCon.unshift({ contractor: cname, rule: String(e.rule || e.notes || '').trim(), custom: true });
      return setFiAirtableConfig({ customContractors: nextCon });
    }
    var cityName = String(e.city || e.name || '').trim();
    if (!cityName) return { ok: false, error: 'City / Town name is required.' };
    var nextCities = cfg.customCities.filter(function (x) { return x && String(x.city || '').toLowerCase() !== cityName.toLowerCase(); });
    nextCities.unshift({
      city: cityName,
      channel: String(e.channel || 'portal').trim(),
      portalUrl: String(e.portalUrl || '').trim(),
      phone: String(e.phone || '').trim(),
      outOfState: Boolean(e.outOfState),
      vpnRequired: Boolean(e.vpnRequired || e.outOfState),
      advanceLimitDays: Number(e.advanceLimitDays) || 7,
      timeframeInstructions: String(e.timeframeInstructions || '').trim(),
      ladderRule: String(e.ladderRule || '').trim(),
      notes: String(e.notes || '').trim(),
      custom: true
    });
    return setFiAirtableConfig({ customCities: nextCities });
  }

  function importFiCodebookCsv(rows) {
    if (!(isSupervisorOrUp() || hasPermission('manage_integrations'))) {
      return { ok: false, error: 'Supervisor or Admin role required to import Codebook CSV.' };
    }
    var arr = Array.isArray(rows) ? rows : [];
    var cfg = getFiAirtableConfig();
    var cities = cfg.customCities.slice();
    var contractors = cfg.customContractors.slice();
    var added = 0;
    arr.forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      var city = String(r.city || r.City || r.municipality || r.Municipality || '').trim();
      var contractor = String(r.contractor || r.Contractor || r.account || r.Account || '').trim();
      if (contractor && !city) {
        contractors = contractors.filter(function (x) { return x && String(x.contractor || '').toLowerCase() !== contractor.toLowerCase(); });
        contractors.unshift({ contractor: contractor, rule: String(r.rule || r.notes || r.Notes || r.guidelines || '').trim(), custom: true });
        added++;
      } else if (city) {
        var stStr = String(r.state || r.State || '').trim().toUpperCase();
        var oos = Boolean(r.outOfState || (stStr && stStr !== 'CA' && stStr !== 'CALIFORNIA'));
        cities = cities.filter(function (x) { return x && String(x.city || '').toLowerCase() !== city.toLowerCase(); });
        cities.unshift({
          city: city,
          channel: String(r.channel || r.Channel || 'portal').trim(),
          portalUrl: String(r.portalUrl || r.portal || r.url || r.URL || '').trim(),
          phone: String(r.phone || r.Phone || '').trim(),
          outOfState: oos,
          vpnRequired: Boolean(r.vpnRequired || oos),
          advanceLimitDays: Number(r.advanceLimitDays || r.advanceDays || 7) || 7,
          timeframeInstructions: String(r.timeframeInstructions || r.timeframe || '').trim(),
          ladderRule: String(r.ladderRule || r.ladder || '').trim(),
          notes: String(r.notes || r.Notes || '').trim(),
          custom: true
        });
        added++;
      }
    });
    if (added > 0) setFiAirtableConfig({ customCities: cities, customContractors: contractors });
    return { ok: true, added: added };
  }

  function deleteWorkspaceLog(logId) {
    if (!isQaOrSupervisorOrUp()) {
      return { ok: false, error: 'Only Supervisor, QA, or above can remove ledger entries. Submit a Correction Request instead.' };
    }
    var s = getState();
    if (!logId) return { ok: false, error: 'Missing log ID.' };
    var beforeLen = (s.workspaceLogs || []).length;
    s.workspaceLogs = (s.workspaceLogs || []).filter(function (l) { return l && l.id !== logId; });
    s.deletedWorkspaceLogIds = s.deletedWorkspaceLogIds || [];
    if (s.deletedWorkspaceLogIds.indexOf(logId) === -1) {
      s.deletedWorkspaceLogIds.push(logId);
      if (s.deletedWorkspaceLogIds.length > 1000) s.deletedWorkspaceLogIds = s.deletedWorkspaceLogIds.slice(-1000);
    }
    if (pendingDeletedWorkspaceLogIds.indexOf(logId) === -1) {
      pendingDeletedWorkspaceLogIds.push(logId);
    }
    delete dirtyWorkspaceLogIds[logId];
    emitAction('deleteWorkspaceLog', logId);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, deleted: beforeLen - s.workspaceLogs.length };
  }

  function deleteReportingRecords(records) {
    if (!isSupervisorOrUp()) {
      return { ok: false, error: 'Only Supervisors and above can delete reporting data.' };
    }
    var list = Array.isArray(records) ? records : (records ? [records] : []);
    if (!list.length) return { ok: false, error: 'No records selected to delete.' };
    var s = getState();
    var ts = nowMs();
    var invDelIds = {};
    var wsDelIds = {};
    var obResetIds = {};
    var obJobNums = {};
    list.forEach(function (rec) {
      if (!rec) return;
      var src = String(rec.sourceType || '').toLowerCase();
      var rid = String(rec.id || '').trim();
      var instId = String(rec.instanceId || '').trim();
      if (src === 'invoicing') {
        if (rid) invDelIds[rid] = true;
      } else if (src === 'fi-outbound') {
        var rawObId = instId || rid.replace(/^fiq-/, '');
        if (rawObId) obResetIds[rawObId] = true;
        if (rec.refNumber && rec.refNumber !== '—') obJobNums[String(rec.refNumber).trim()] = true;
      } else {
        if (rid) wsDelIds[rid] = true;
      }
    });

    var deletedInv = 0;
    var deletedWs = 0;
    var resetOb = 0;

    if (Object.keys(invDelIds).length) {
      s.deletedInvoicingIds = s.deletedInvoicingIds || [];
      s.invoicingTracker = (s.invoicingTracker || []).filter(function (r) {
        if (r && invDelIds[r.id]) {
          deletedInv++;
          if (s.deletedInvoicingIds.indexOf(r.id) === -1) s.deletedInvoicingIds.push(r.id);
          if (pendingDeletedInvoicingIds.indexOf(r.id) === -1) pendingDeletedInvoicingIds.push(r.id);
          delete dirtyInvoicingIds[r.id];
          return false;
        }
        return true;
      });
      if (s.deletedInvoicingIds.length > 1000) s.deletedInvoicingIds = s.deletedInvoicingIds.slice(-1000);
      if (s.invoicingTracker.length === 0) s.invoicingSeedCleared = true;
    }

    if (Object.keys(wsDelIds).length) {
      s.deletedWorkspaceLogIds = s.deletedWorkspaceLogIds || [];
      var removedFiJobNums = {};
      s.workspaceLogs = (s.workspaceLogs || []).filter(function (l) {
        if (l && wsDelIds[l.id]) {
          deletedWs++;
          if (l.workflowId === 'ipermit-final-inspection' && l.caseNumber) {
            removedFiJobNums[String(l.caseNumber).trim()] = true;
          }
          if (s.deletedWorkspaceLogIds.indexOf(l.id) === -1) s.deletedWorkspaceLogIds.push(l.id);
          if (pendingDeletedWorkspaceLogIds.indexOf(l.id) === -1) pendingDeletedWorkspaceLogIds.push(l.id);
          delete dirtyWorkspaceLogIds[l.id];
          return false;
        }
        return true;
      });
      if (s.deletedWorkspaceLogIds.length > 1000) s.deletedWorkspaceLogIds = s.deletedWorkspaceLogIds.slice(-1000);
      // Also reset matching fiOutboundQueue items if their matching FI workspaceLog was deleted so they don't resurface
      Object.keys(removedFiJobNums).forEach(function (jn) { obJobNums[jn] = true; });
    }

    if (Object.keys(obResetIds).length || Object.keys(obJobNums).length) {
      (s.fiOutboundQueue || []).forEach(function (q) {
        if (!q) return;
        var hasAct = Number(q.completedAt) > 0 || Number(q.numberOfCalls) > 0 || (q.lastDisposition && q.lastDisposition !== 'New');
        if (!hasAct) return;
        var matched = (q.id && obResetIds[q.id]) || (q.jobNumber && obJobNums[String(q.jobNumber).trim()]);
        if (matched) {
          q.completedAt = 0;
          q.numberOfCalls = 0;
          q.lastDisposition = '';
          q.queueStatus = 'New';
          q.completedBy = '';
          q.completedById = '';
          q.completedByName = '';
          q.handlingSec = 0;
          q.callNote = '';
          q.claimedById = '';
          q.claimedByName = '';
          q.claimedAt = 0;
          q.updatedAt = ts;
          if (q.id) dirtyFiOutboundIds[q.id] = ts;
          resetOb++;
        }
      });
    }

    var totalDeleted = deletedInv + deletedWs + resetOb;
    if (totalDeleted > 0) {
      emitAction('deleteReportingRecords', 'Deleted ' + totalDeleted + ' reporting record(s) (inv:' + deletedInv + ', ws:' + deletedWs + ', fiOb:' + resetOb + ')');
      notifyListeners();
      if (isCloudSyncEnabled()) pushStateToCloud();
    }
    return {
      ok: true,
      deletedCount: totalDeleted,
      breakdown: { invoicing: deletedInv, workflowLogs: deletedWs, fiOutbound: resetOb }
    };
  }

  function clearWorkflowReportingData(workflowId) {
    if (!isSupervisorOrUp()) {
      return { ok: false, error: 'Only Supervisors and above can clear reporting data.' };
    }
    var wf = String(workflowId || 'All').trim();
    var s = getState();
    var targets = [];
    if (wf === 'All' || wf === 'ipermit-invoice') {
      (s.invoicingTracker || []).forEach(function (r) {
        if (r && r.id) targets.push({ id: r.id, sourceType: 'invoicing', workflowId: 'ipermit-invoice', refNumber: r.jobId || '' });
      });
    }
    (s.workspaceLogs || []).forEach(function (l) {
      if (!l || !l.id) return;
      var lWf = l.workflowId || 'ipermit-permit-application';
      if (wf === 'All' || lWf === wf) {
        targets.push({ id: l.id, sourceType: 'workflow', workflowId: lWf, refNumber: l.caseNumber || '' });
      }
    });
    if (wf === 'All' || wf === 'ipermit-final-inspection') {
      (s.fiOutboundQueue || []).forEach(function (q) {
        if (!q) return;
        var hasAct = Number(q.completedAt) > 0 || Number(q.numberOfCalls) > 0 || (q.lastDisposition && q.lastDisposition !== 'New');
        if (hasAct) {
          targets.push({ id: 'fiq-' + (q.id || q.jobNumber), instanceId: q.id || '', sourceType: 'fi-outbound', workflowId: 'ipermit-final-inspection', refNumber: q.jobNumber || '' });
        }
      });
    }
    if (!targets.length) {
      return { ok: true, deletedCount: 0, breakdown: { invoicing: 0, workflowLogs: 0, fiOutbound: 0 } };
    }
    return deleteReportingRecords(targets);
  }

  function addInvoicingRecord(payload) {
    var p = payload || {};
    var jobId = String(p.jobId || '').trim();
    var company = String(p.company || '').trim();
    if (!jobId) {
      return { ok: false, error: 'Please enter a Zoho Job ID before recording.' };
    }
    var s = getState();
    var activeEmp = getActiveEmployee();
    var tz = s.selectedTimezone || (activeEmp && activeEmp.timezone) || 'America/New_York';
    var todayUs = (function () {
      var dk = Solari.Time.getDateKeyInZone(nowMs(), tz);
      var pts = dk.split('-');
      return pts.length === 3 ? (Number(pts[1]) + '/' + Number(pts[2]) + '/' + pts[0]) : dk;
    })();
    var qbInv = String(p.qbInvoiceNumber || p.invoiceNumber || '').trim();
    var rawStatus = String(p.status || '').trim();
    if (rawStatus === 'Completed') rawStatus = 'Invoiced';
    var feesInExt = Boolean(p.feesInExt || rawStatus.indexOf('Fees') !== -1);
    var needsReview = Boolean(p.needsReview || p.heldForJenReview || feesInExt);
    var status = rawStatus || (feesInExt ? 'Fees in Ext — Needs Review' : 'Invoiced');
    var now = nowMs();
    var hSec = Math.max(0, Number(p.handlingSec) || 0);
    var completedAt = Number(p.completedAt) || now;
    var startedAt = Number(p.startedAt) || (completedAt - hSec * 1000);
    if (!hSec && completedAt > startedAt) hSec = Math.round((completedAt - startedAt) / 1000);
    var item = {
      id: uid('inv'),
      instanceId: String(p.instanceId || ('inst-' + uid('mc').slice(3))),
      jobId: jobId,
      date: String(p.date || todayUs).trim(),
      company: company || 'Unspecified Company',
      qbInvoiceNumber: qbInv,
      status: status,
      notes: String(p.notes || '').trim(),
      feesInExt: feesInExt,
      heldForJenReview: Boolean(p.heldForJenReview || feesInExt || needsReview),
      needsReview: needsReview,
      reviewNote: String(p.reviewNote || '').trim(),
      reviewFlaggedAt: needsReview ? now : 0,
      reviewFlaggedBy: needsReview ? ((activeEmp && activeEmp.name) || 'Jeneza Gallego') : '',
      zohoPriceVerified: Boolean(p.zohoPriceVerified),
      qboEmailsChecked: Boolean(p.qboEmailsChecked),
      qboFeesOrdered: Boolean(p.qboFeesOrdered),
      handlingSec: hSec,
      startedAt: startedAt,
      completedAt: completedAt,
      agentId: (activeEmp && activeEmp.id) || '',
      agentName: (activeEmp && activeEmp.name) || 'Jeneza Gallego',
      agentEmail: (activeEmp && activeEmp.email) || '',
      clientName: 'iPermit',
      workflowId: String(p.workflowId || 'ipermit-invoice'),
      workflowName: String(p.workflowName || 'iPermit · Invoice'),
      createdAt: now,
      updatedAt: now
    };
    s.invoicingTracker = s.invoicingTracker || [];
    s.invoicingTracker.unshift(item);
    s.invoicingSeedCleared = false;
    dirtyInvoicingIds[item.id] = item.updatedAt;
    emitAction('addInvoicingRecord', 'Job #' + item.jobId + ' -> ' + item.status);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: item };
  }

  function updateInvoicingRecord(recordId, patch) {
    var s = getState();
    var item = (s.invoicingTracker || []).find(function (r) { return r && r.id === recordId; });
    if (!item) return { ok: false, error: 'Invoicing record not found.' };
    var pt = patch || {};
    var activeEmp = getActiveEmployee();
    if (pt.jobId !== undefined) item.jobId = String(pt.jobId).trim();
    if (pt.date !== undefined) item.date = String(pt.date).trim();
    if (pt.company !== undefined) item.company = String(pt.company).trim();
    if (pt.qbInvoiceNumber !== undefined) item.qbInvoiceNumber = String(pt.qbInvoiceNumber).trim();
    if (pt.status !== undefined) {
      var nextSt = String(pt.status).trim();
      item.status = nextSt === 'Completed' ? 'Invoiced' : nextSt;
    }
    if (pt.notes !== undefined) item.notes = String(pt.notes).trim();
    if (typeof pt.feesInExt === 'boolean') item.feesInExt = pt.feesInExt;
    if (typeof pt.heldForJenReview === 'boolean') item.heldForJenReview = pt.heldForJenReview;
    if (typeof pt.needsReview === 'boolean') {
      item.needsReview = pt.needsReview;
      item.heldForJenReview = pt.needsReview || Boolean(item.feesInExt);
      if (pt.needsReview) {
        item.reviewFlaggedAt = item.reviewFlaggedAt || nowMs();
        item.reviewFlaggedBy = item.reviewFlaggedBy || ((activeEmp && activeEmp.name) || 'Agent');
      } else {
        item.reviewFlaggedAt = 0;
        item.reviewFlaggedBy = '';
      }
    }
    if (pt.reviewNote !== undefined) item.reviewNote = String(pt.reviewNote).trim();
    if (typeof pt.zohoPriceVerified === 'boolean') item.zohoPriceVerified = pt.zohoPriceVerified;
    if (typeof pt.qboEmailsChecked === 'boolean') item.qboEmailsChecked = pt.qboEmailsChecked;
    if (typeof pt.qboFeesOrdered === 'boolean') item.qboFeesOrdered = pt.qboFeesOrdered;
    item.updatedAt = nowMs();
    dirtyInvoicingIds[item.id] = item.updatedAt;
    emitAction('updateInvoicingRecord', item.jobId + ' · ' + item.status);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: item };
  }

  function toggleInvoicingReviewFlag(recordId, reviewNote) {
    var s = getState();
    var item = (s.invoicingTracker || []).find(function (r) { return r && r.id === recordId; });
    if (!item) return { ok: false, error: 'Invoicing record not found.' };
    var nextFlag = !Boolean(item.needsReview);
    var patch = { needsReview: nextFlag };
    if (reviewNote !== undefined) patch.reviewNote = String(reviewNote || '').trim();
    return updateInvoicingRecord(recordId, patch);
  }

  var EOD_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function normalizeEodRecipients(input) {
    var rawList = [];
    if (Array.isArray(input)) {
      rawList = input.slice();
    } else if (typeof input === 'string') {
      rawList = input.split(/[,;\n\r]+/);
    }
    var valid = [];
    var invalid = [];
    var seen = {};
    rawList.forEach(function (entry) {
      var clean = String(entry || '').trim().toLowerCase();
      if (!clean) return;
      if (!EOD_EMAIL_RE.test(clean)) {
        invalid.push(String(entry || '').trim());
        return;
      }
      if (!seen[clean]) {
        seen[clean] = true;
        valid.push(clean);
      }
    });
    return { valid: valid, invalid: invalid };
  }

  function resolveEodConfigKey(workflowId) {
    var w = String(workflowId || '').trim().toLowerCase();
    if (w === 'ipermit-final-inspection-ars') return 'fiArsEodReportConfig';
    if (w === 'ipermit-final-inspection') return 'fiEodReportConfig';
    return 'eodReportConfig';
  }

  function getEodReportConfig(workflowId) {
    var s = getState();
    var cfgKey = resolveEodConfigKey(workflowId);
    if (cfgKey === 'fiArsEodReportConfig') {
      var stdFiRecips = (s.integrations && s.integrations.fiEodReportConfig && Array.isArray(s.integrations.fiEodReportConfig.recipients) && s.integrations.fiEodReportConfig.recipients.length)
        ? s.integrations.fiEodReportConfig.recipients.slice()
        : ['jp@solaristaffing.com', 'jmansueto@solaristaffing.com'];
      var arsSaved = (s.integrations && s.integrations.fiArsEodReportConfig) || {
        workflowId: 'ipermit-final-inspection-ars',
        enabled: false,
        senderEmail: 'jp@solaristaffing.com',
        recipients: stdFiRecips,
        recipientsVersion: 3,
        recipientsCustomized: false,
        tzVersion: 2,
        agentMatch: '',
        sendHour: 17,
        timezone: DEFAULT_PLATFORM_TZ,
        sendOnClockOut: false,
        eodEmailWebhookUrl: '',
        useContractBridge: false,
        lastSentDateKey: '',
        lastSentShiftId: ''
      };
      return Object.assign({}, arsSaved, { recipients: stdFiRecips });
    }
    if (cfgKey === 'fiEodReportConfig') {
      return (s.integrations && s.integrations.fiEodReportConfig) || {
        workflowId: 'ipermit-final-inspection',
        enabled: true,
        senderEmail: 'jp@solaristaffing.com',
        recipients: ['jp@solaristaffing.com', 'jmansueto@solaristaffing.com'],
        recipientsVersion: 3,
        recipientsCustomized: true,
        tzVersion: 2,
        agentMatch: '',
        sendHour: 17,
        timezone: DEFAULT_PLATFORM_TZ,
        sendOnClockOut: true,
        eodEmailWebhookUrl: '',
        useContractBridge: false,
        lastSentDateKey: '',
        lastSentShiftId: ''
      };
    }
    return (s.integrations && s.integrations.eodReportConfig) || {
      workflowId: 'ipermit-invoice',
      enabled: true,
      senderEmail: 'jp@solaristaffing.com',
      recipients: ['jp@solaristaffing.com', 'jgallego@ipermitusa.com', 'jjacoby@ipermitusa.com', 'kjacoby@ipermitusa.com'],
      recipientsVersion: 3,
      recipientsCustomized: false,
      tzVersion: 2,
      agentMatch: 'Jeneza',
      sendHour: 17,
      timezone: DEFAULT_PLATFORM_TZ,
      sendOnClockOut: true,
      eodEmailWebhookUrl: '',
      useContractBridge: false,
      lastSentDateKey: '',
      lastSentShiftId: ''
    };
  }

  function setEodReportConfig(patch, workflowId) {
    var s = getState();
    s.integrations = s.integrations || {};
    var p = patch || {};
    var wfId = workflowId || p.workflowId || 'ipermit-invoice';
    var cfgKey = resolveEodConfigKey(wfId);
    var isFiArs = cfgKey === 'fiArsEodReportConfig';
    var isFi = cfgKey === 'fiEodReportConfig';
    var isAnyFi = isFi || isFiArs;
    var prev = getEodReportConfig(wfId);
    var nextRecips = Array.isArray(prev.recipients) ? prev.recipients.slice() : [];
    var invalidEmails = [];
    if (p.recipients !== undefined) {
      var parsedRecips = normalizeEodRecipients(p.recipients);
      invalidEmails = parsedRecips.invalid;
      if (parsedRecips.valid.length) {
        nextRecips = parsedRecips.valid;
      }
    }
    if (!nextRecips.length) {
      var stdFiRecipsFallback = (s.integrations && s.integrations.fiEodReportConfig && Array.isArray(s.integrations.fiEodReportConfig.recipients) && s.integrations.fiEodReportConfig.recipients.length)
        ? s.integrations.fiEodReportConfig.recipients.slice()
        : ['jp@solaristaffing.com', 'jmansueto@solaristaffing.com'];
      nextRecips = isFiArs
        ? stdFiRecipsFallback
        : (isFi
          ? ['jp@solaristaffing.com', 'jmansueto@solaristaffing.com']
          : ['jp@solaristaffing.com', 'jgallego@ipermitusa.com', 'jjacoby@ipermitusa.com', 'kjacoby@ipermitusa.com']);
    }
    var contractHook = String((s.integrations && s.integrations.googleContractWebhookUrl) || '').trim();
    var requestedHook = p.eodEmailWebhookUrl !== undefined ? String(p.eodEmailWebhookUrl || '').trim() : prev.eodEmailWebhookUrl;
    var blockedContractHook = Boolean(contractHook && requestedHook && requestedHook === contractHook);
    if (blockedContractHook) {
      requestedHook = (prev.eodEmailWebhookUrl && prev.eodEmailWebhookUrl !== contractHook) ? prev.eodEmailWebhookUrl : '';
    }
    var nextSender = p.senderEmail !== undefined ? (String(p.senderEmail || 'jp@solaristaffing.com').trim() || 'jp@solaristaffing.com') : (prev.senderEmail || 'jp@solaristaffing.com');
    var nextAgentMatch = p.agentMatch !== undefined
      ? String(p.agentMatch || '').trim()
      : (prev.agentMatch !== undefined ? String(prev.agentMatch) : (isAnyFi ? '' : 'Jeneza'));
    if (!isAnyFi && !nextAgentMatch) nextAgentMatch = 'Jeneza';
    s.integrations[cfgKey] = {
      workflowId: isFiArs ? 'ipermit-final-inspection-ars' : (isFi ? 'ipermit-final-inspection' : 'ipermit-invoice'),
      enabled: p.enabled !== undefined ? Boolean(p.enabled) : prev.enabled,
      senderEmail: nextSender,
      recipients: nextRecips,
      recipientsVersion: 3,
      recipientsCustomized: true,
      tzVersion: 2,
      agentMatch: nextAgentMatch,
      sendHour: p.sendHour !== undefined ? Math.max(0, Math.min(23, Number(p.sendHour) || 0)) : prev.sendHour,
      timezone: p.timezone !== undefined ? (String(p.timezone || DEFAULT_PLATFORM_TZ).trim() || DEFAULT_PLATFORM_TZ) : (prev.timezone || DEFAULT_PLATFORM_TZ),
      sendOnClockOut: p.sendOnClockOut !== undefined ? Boolean(p.sendOnClockOut) : prev.sendOnClockOut,
      eodEmailWebhookUrl: requestedHook,
      useContractBridge: false,
      lastSentDateKey: p.lastSentDateKey !== undefined ? String(p.lastSentDateKey || '') : (prev.lastSentDateKey || ''),
      lastSentShiftId: p.lastSentShiftId !== undefined ? String(p.lastSentShiftId || '') : (prev.lastSentShiftId || '')
    };
    if (isAnyFi) {
      var otherFiKey = isFiArs ? 'fiEodReportConfig' : 'fiArsEodReportConfig';
      var otherFiWf = isFiArs ? 'ipermit-final-inspection' : 'ipermit-final-inspection-ars';
      var otherPrev = (s.integrations && s.integrations[otherFiKey]) || {};
      s.integrations[otherFiKey] = Object.assign({
        workflowId: otherFiWf,
        enabled: isFiArs ? true : false,
        senderEmail: nextSender,
        recipientsVersion: 3,
        recipientsCustomized: true,
        tzVersion: 2,
        agentMatch: '',
        sendHour: 17,
        timezone: DEFAULT_PLATFORM_TZ,
        sendOnClockOut: isFiArs ? true : false,
        eodEmailWebhookUrl: '',
        useContractBridge: false,
        lastSentDateKey: '',
        lastSentShiftId: ''
      }, otherPrev, {
        workflowId: otherFiWf,
        recipients: nextRecips.slice(),
        recipientsVersion: 3,
        recipientsCustomized: true
      });
    }
    emitAction('setEodReportConfig', (isFiArs ? '[FI-ARS] ' : (isFi ? '[FI] ' : '[INV] ')) + nextRecips.join(', '));
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return Object.assign(
      {},
      s.integrations[cfgKey],
      blockedContractHook ? { rejectedContractBridgeUrl: true } : {},
      invalidEmails.length ? { invalidEmails: invalidEmails } : {}
    );
  }

  function addEodRecipient(rawEmail, workflowId) {
    var wfId = workflowId || 'ipermit-invoice';
    var parsed = normalizeEodRecipients(rawEmail);
    if (!parsed.valid.length) {
      return {
        ok: false,
        error: parsed.invalid.length
          ? ('Invalid email address: ' + parsed.invalid.join(', '))
          : 'Enter a valid email address (e.g. name@domain.com).'
      };
    }
    var prev = getEodReportConfig(wfId);
    var merged = (prev.recipients || []).slice();
    var added = [];
    parsed.valid.forEach(function (em) {
      if (!merged.some(function (x) { return String(x || '').toLowerCase() === em; })) {
        merged.push(em);
        added.push(em);
      }
    });
    if (!added.length) {
      return { ok: false, duplicate: true, recipients: merged, error: parsed.valid.join(', ') + ' is already in the recipient list.' };
    }
    var saved = setEodReportConfig({ recipients: merged }, wfId);
    return { ok: true, added: added, invalid: parsed.invalid, recipients: saved.recipients };
  }

  function removeEodRecipient(email, workflowId) {
    var wfId = workflowId || 'ipermit-invoice';
    var target = String(email || '').trim().toLowerCase();
    if (!target) return { ok: false, error: 'Missing recipient email.' };
    var prev = getEodReportConfig(wfId);
    var cur = (prev.recipients || []).slice();
    var remaining = cur.filter(function (x) { return String(x || '').trim().toLowerCase() !== target; });
    if (remaining.length === cur.length) {
      return { ok: false, error: 'Recipient not found.' };
    }
    if (!remaining.length) {
      return { ok: false, error: 'At least 1 recipient is required. Add another email before removing the last one.' };
    }
    var saved = setEodReportConfig({ recipients: remaining }, wfId);
    return { ok: true, removed: target, recipients: saved.recipients };
  }

  function sendEodReportEmail(payload) {
    var s = getState();
    var p = payload || {};
    var wfId = String(p.workflowId || 'ipermit-invoice').trim().toLowerCase();
    var isFiArs = wfId === 'ipermit-final-inspection-ars';
    var isFi = wfId === 'ipermit-final-inspection';
    var isAnyFi = isFi || isFiArs;
    var cfgKey = resolveEodConfigKey(wfId);
    var cfg = getEodReportConfig(wfId);
    var fiCfg = getEodReportConfig('ipermit-final-inspection');
    var invCfg = getEodReportConfig('ipermit-invoice');
    var contractHook = String((s.integrations && s.integrations.googleContractWebhookUrl) || '').trim();
    var dedicatedHook = String(cfg.eodEmailWebhookUrl || (isFiArs ? (fiCfg.eodEmailWebhookUrl || invCfg.eodEmailWebhookUrl) : (isFi ? invCfg.eodEmailWebhookUrl : '')) || '').trim();
    if (contractHook && dedicatedHook === contractHook) dedicatedHook = '';
    var normalizedRecips = normalizeEodRecipients(p.recipients !== undefined ? p.recipients : cfg.recipients);
    if (!normalizedRecips.valid.length) {
      return Promise.resolve({
        ok: false,
        configured: false,
        emailSent: false,
        error: 'At least one valid recipient email address is required before sending.'
      });
    }
    var body = Object.assign({
      workflowId: isFiArs ? 'ipermit-final-inspection-ars' : (isFi ? 'ipermit-final-inspection' : 'ipermit-invoice'),
      senderEmail: cfg.senderEmail || 'jp@solaristaffing.com',
      webhookUrl: dedicatedHook,
      useContractBridge: false,
      reportFormatVersion: isAnyFi ? 1 : 22,
      dateKey: p.dateKey || Solari.Time.getDateKeyInZone(nowMs(), cfg.timezone || DEFAULT_PLATFORM_TZ)
    }, p, {
      recipients: normalizedRecips.valid
    });
    if (!isCloudSyncEnabled() && !global.SOLARI_API_BASE_URL) {
      return Promise.resolve({
        ok: false,
        configured: false,
        offline: true,
        error: 'Cloud Worker sync/email requires hosted QA login.'
      });
    }
    return callBackendApi('/api/reporting/send-eod-email', 'POST', body).then(function (res) {
      if (res && res.ok) {
        s.eodEmailLogs = s.eodEmailLogs || [];
        var logId = (res && res.logId) || uid('eod');
        if (!s.eodEmailLogs.some(function (l) { return l && l.id === logId; })) {
          s.eodEmailLogs.unshift({
            id: logId,
            workflowId: body.workflowId,
            dateKey: body.dateKey,
            recipients: res.recipients || body.recipients,
            subject: body.subject || ((isFiArs ? 'iPermit Final Inspection (ARS Outbound)' : (isFi ? 'iPermit Final Inspection' : 'iPermit Invoice')) + ' - End of Day Report - ' + (body.dateKey || '')),
            provider: res.provider || 'worker',
            emailSent: Boolean(res.emailSent),
            trigger: body.trigger || 'manual',
            sentAt: nowMs()
          });
        }
        s.eodEmailLogs = s.eodEmailLogs.slice(0, 50);
        if (res.emailSent && !body.sampleOnly && s.integrations && s.integrations[cfgKey]) {
          s.integrations[cfgKey].lastSentDateKey = body.dateKey;
        }
        emitAction('sendEodReportEmail', (isFiArs ? '[FI-ARS] ' : (isFi ? '[FI] ' : '[INV] ')) + (res.emailSent ? 'Sent -> ' : 'Queued -> ') + (res.recipients || body.recipients || []).join(', '));
        notifyListeners();
      }
      return res;
    }).catch(function (err) {
      return { ok: false, configured: false, error: (err && err.message) || 'EOD email request failed.' };
    });
  }

  function sendApplicantConfirmationEmail(candidateId) {
    var cid = String(candidateId || '').trim();
    if (!cid) return Promise.resolve({ ok: false, emailSent: false, error: 'Missing candidate ID.' });
    if (!isCloudSyncEnabled() && !global.SOLARI_API_BASE_URL) {
      return Promise.resolve({ ok: false, emailSent: false, offline: true, error: 'Cloud Worker email requires hosted QA login.' });
    }
    return cloudFetchJson('/api/recruitment/send-applicant-confirmation', 'POST', { candidateId: cid }).then(function (res) {
      var s = getState();
      var cand = (s.candidates || []).find(function (c) { return c && c.id === cid; });
      if (cand) {
        if (res && res.emailSent) {
          cand.confirmationEmailSent = true;
          cand.confirmationEmailSentAt = res.sentAt || nowMs();
          cand.confirmationEmailProvider = res.provider || 'cloudflare_email_service';
          cand.confirmationEmailId = res.messageId || '';
          cand.confirmationEmailError = '';
        } else if (res && res.error) {
          cand.confirmationEmailError = String(res.error);
        }
        save();
        notifyListeners();
      }
      return res;
    }).catch(function (err) {
      return { ok: false, emailSent: false, error: (err && err.message) || 'Failed to send confirmation email.' };
    });
  }

  function savePayrollRun(runRec) {
    if (!runRec || !runRec.cutoffKey) return { ok: false, error: 'Missing cut-off key.' };
    var s = getState();
    s.payrollRuns = Array.isArray(s.payrollRuns) ? s.payrollRuns : [];
    var active = getActiveEmployee();
    var rec = Object.assign({}, runRec, {
      id: runRec.id || uid('prun'),
      finalizedBy: runRec.finalizedBy || (active && active.name) || 'Manager',
      finalizedAt: nowMs(),
      status: runRec.status || 'Finalized'
    });
    var idx = s.payrollRuns.findIndex(function (r) { return r && r.cutoffKey === rec.cutoffKey; });
    if (idx !== -1) s.payrollRuns[idx] = rec;
    else s.payrollRuns.unshift(rec);
    save();
    emitAction('savePayrollRun', rec.cutoffLabel || rec.cutoffKey);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: rec };
  }

  function savePayslip(psObj) {
    if (!psObj || !psObj.paystubId) return { ok: false, error: 'Missing Paystub ID.' };
    var s = getState();
    s.payslips = Array.isArray(s.payslips) ? s.payslips : [];
    var copy = Object.assign({}, psObj, { updatedAt: nowMs() });
    var idx = s.payslips.findIndex(function (p) { return p && p.paystubId === copy.paystubId; });
    if (idx !== -1) s.payslips[idx] = copy;
    else s.payslips.unshift(copy);
    save();
    emitAction('savePayslip', copy.paystubId);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: copy };
  }

  function deletePayslip(paystubId) {
    var s = getState();
    s.payslips = (s.payslips || []).filter(function (p) { return p && p.paystubId !== paystubId; });
    save();
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true };
  }

  function sendPayslipFinalApprovalEmail(payslipObj) {
    if (!payslipObj || !payslipObj.employeeId) {
      return Promise.resolve({ ok: false, emailSent: false, error: 'Missing payslip or employee ID.' });
    }
    var s = getState();
    var emp = (s.employees || []).find(function (e) { return e && e.id === payslipObj.employeeId; });
    var toEmail = String((payslipObj.employeeEmail || (emp && emp.email)) || '').trim();
    if (!toEmail || toEmail.indexOf('@') === -1) {
      return Promise.resolve({ ok: false, emailSent: false, error: 'No valid work email on file for ' + (payslipObj.employeeName || payslipObj.employeeId) + '.' });
    }
    if (!isCloudSyncEnabled() && !global.SOLARI_API_BASE_URL) {
      return Promise.resolve({ ok: false, emailSent: false, offline: true, error: 'Automated paystub email requires hosted ERP cloud sync.' });
    }
    var payload = {
      employeeId: payslipObj.employeeId,
      toEmail: toEmail,
      payslip: Object.assign({}, payslipObj, { employeeEmail: toEmail })
    };
    return cloudFetchJson('/api/payroll/send-payslip-email', 'POST', payload).then(function (res) {
      var st = getState();
      st.payslips = Array.isArray(st.payslips) ? st.payslips : [];
      var found = st.payslips.find(function (p) { return p && p.paystubId === payslipObj.paystubId; });
      if (found) {
        if (res && res.emailSent) {
          found.emailSent = true;
          found.emailSentAt = res.sentAt || nowMs();
          found.emailProvider = res.provider || 'cloudflare_email_service';
          found.emailMessageId = res.messageId || '';
          found.emailTo = toEmail;
          found.emailError = '';
        } else if (res && res.error) {
          found.emailError = String(res.error);
        }
        save();
        notifyListeners();
        if (isCloudSyncEnabled()) pushStateToCloud();
      }
      return res;
    }).catch(function (err) {
      return { ok: false, emailSent: false, error: (err && err.message) || 'Failed to dispatch paystub email.' };
    });
  }

  function finalizePayslipApproval(psObj) {
    if (!isManagerOrUp()) {
      return Promise.resolve({ ok: false, emailSent: false, error: 'Only Manager and above can grant Final Approval on paystubs.' });
    }
    if (!psObj || !psObj.paystubId) {
      return Promise.resolve({ ok: false, emailSent: false, error: 'Missing Paystub ID.' });
    }
    var actor = getActiveEmployee();
    var s = getState();
    var emp = (s.employees || []).find(function (e) { return e && e.id === psObj.employeeId; });
    var finalized = Object.assign({}, psObj, {
      employeeEmail: psObj.employeeEmail || (emp && emp.email) || '',
      paymentStatus: 'Final Approved',
      finalApproved: true,
      finalApprovedBy: (actor && actor.name) || 'Manager',
      finalApprovedAt: nowMs()
    });
    savePayslip(finalized);
    s.auditTrail = Array.isArray(s.auditTrail) ? s.auditTrail : [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: finalized.employeeId || '',
      action: 'Paystub Final Approved',
      detail: finalized.paystubId + ' for ' + finalized.employeeName + ' (' + finalized.payPeriod + ') finalized by ' + finalized.finalApprovedBy,
      actor: finalized.finalApprovedBy,
      at: nowMs()
    });
    if (isCloudSyncEnabled()) pushStateToCloud();
    return sendPayslipFinalApprovalEmail(finalized).then(function (emailRes) {
      return Object.assign({ ok: true, record: finalized }, emailRes || {});
    });
  }

  function deleteInvoicingRecord(recordId) {
    if (!isQaOrSupervisorOrUp()) {
      return { ok: false, error: 'Only Supervisor, QA, or above can remove ledger entries. Submit a Correction Request instead.' };
    }
    var s = getState();
    var target = (s.invoicingTracker || []).find(function (r) { return r && r.id === recordId; });
    if (!target) return { ok: false, error: 'Record not found.' };
    s.invoicingTracker = (s.invoicingTracker || []).filter(function (r) { return r && r.id !== recordId; });
    s.deletedInvoicingIds = s.deletedInvoicingIds || [];
    if (s.deletedInvoicingIds.indexOf(recordId) === -1) {
      s.deletedInvoicingIds.push(recordId);
    }
    if (pendingDeletedInvoicingIds.indexOf(recordId) === -1) {
      pendingDeletedInvoicingIds.push(recordId);
    }
    delete dirtyInvoicingIds[recordId];
    if (s.invoicingTracker.length === 0) s.invoicingSeedCleared = true;
    emitAction('deleteInvoicingRecord', target.jobId || recordId);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true };
  }

  function importInvoicingCsvRows(rows) {
    var s = getState();
    var activeEmp = getActiveEmployee();
    s.invoicingTracker = s.invoicingTracker || [];
    var existingKey = {};
    s.invoicingTracker.forEach(function (r) {
      if (r) existingKey[String(r.jobId || '').trim() + '::' + String(r.qbInvoiceNumber || '').trim()] = true;
    });
    var added = 0;
    (rows || []).forEach(function (row, idx) {
      if (!row) return;
      var jobId = String(row.jobId || row['JOB ID'] || row.JobID || '').trim();
      var date = String(row.date || row.Date || '12/3/2026').trim();
      var company = String(row.company || row.Company || '').trim();
      var invNum = String(row.qbInvoiceNumber || row['Invoice #'] || row.Invoice || '').trim();
      var rawStatus = String(row.status || row.Status || '').trim();
      if (rawStatus === 'Completed') rawStatus = 'Invoiced';
      var notes = String(row.notes || row.Notes || '').trim();
      if (!jobId && !company && !invNum) return;
      var key = jobId + '::' + invNum;
      if (existingKey[key]) return;
      existingKey[key] = true;
      var combined = rawStatus + ' ' + notes;
      var feesInExt = /fees?\s*in\s*ext|external|permit|processing/i.test(combined);
      var needsRev = Boolean(feesInExt || /jen|review|hold/i.test(combined));
      var newId = uid('invimp') + '-' + idx;
      var nowImp = nowMs();
      s.invoicingTracker.unshift({
        id: newId,
        jobId: jobId,
        date: date,
        company: company,
        qbInvoiceNumber: invNum,
        status: rawStatus || (invNum ? 'Invoiced' : 'Pending'),
        notes: notes,
        feesInExt: feesInExt,
        heldForJenReview: needsRev,
        needsReview: needsRev,
        reviewNote: '',
        zohoPriceVerified: Boolean(invNum),
        qboEmailsChecked: Boolean(invNum),
        qboFeesOrdered: Boolean(invNum),
        handlingSec: Math.max(0, Number(row.handlingSec) || 0),
        agentId: (activeEmp && activeEmp.id) || 'emp-jeneza',
        agentName: (activeEmp && activeEmp.name) || 'Jeneza Gallego',
        workflowId: 'proj-ipermit-inv',
        workflowName: 'iPermit · Invoicing',
        createdAt: nowImp,
        updatedAt: nowImp
      });
      dirtyInvoicingIds[newId] = nowImp;
      added++;
    });
    if (added > 0) {
      s.invoicingSeedCleared = false;
      emitAction('importInvoicingCsv', added + ' rows imported');
      notifyListeners();
      if (isCloudSyncEnabled()) pushStateToCloud();
    }
    return { ok: true, added: added, total: s.invoicingTracker.length };
  }

  var NON_CA_STATE_SUFFIX_RE = /(?:\s*-\s*|\s+)(TX|NV|FL|MD|WA|AZ|VA|NC|SC|GA|CO|OR|UT|TN|OH|PA|NJ|NY|IL|IN|MO|OK|LA|AL|MS|KY|AR|KS|NE|IA|MN|WI|MI|MA|CT|DE|DC|HI|AK)\b/i;

  function isCaliforniaAssignedCityRow(streetAddress, assignedCity) {
    var addr = String(streetAddress || '').trim();
    var city = String(assignedCity || '').trim();
    if (!city || NON_CA_STATE_SUFFIX_RE.test(city)) return false;
    return /,\s*CA(\s+\d{5}(-\d{4})?)?\b/i.test(addr);
  }

  function isExcludedRiversideRow(r) {
    if (!r) return true;
    var city = String(r.assignedCity || '').trim();
    var addr = String(r.streetAddress || '').trim();
    var jur = (r.detectedJurisdiction && (r.detectedJurisdiction.airtableLookupKey || r.detectedJurisdiction.county || r.detectedJurisdiction.city)) || '';
    return /county\s+of\s+riverside|riverside\s*-\s*riverside|\briverside\b/i.test(city) ||
      /county\s+of\s+riverside/i.test(addr + ' ' + jur);
  }

  function removeCompletedFromFiOutboundQueue(s, jobId, jobNumber) {
    if (!s) return 0;
    s.fiOutboundQueue = Array.isArray(s.fiOutboundQueue) ? s.fiOutboundQueue : [];
    s.deletedFiOutboundIds = Array.isArray(s.deletedFiOutboundIds) ? s.deletedFiOutboundIds : [];
    var normNum = String(jobNumber || '').trim();
    if (normNum.toUpperCase() === 'NA') normNum = '';
    var targetId = String(jobId || '').trim();
    if (!targetId && !normNum) return 0;

    var tombIds = {};
    if (targetId) tombIds[targetId] = true;
    var removed = 0;
    s.fiOutboundQueue = s.fiOutboundQueue.filter(function (j) {
      if (!j) return false;
      var jId = String(j.id || '').trim();
      var jNum = String(j.jobNumber || '').trim();
      var match = (targetId && jId === targetId) || (normNum && jNum === normNum);
      if (match) {
        if (jId) tombIds[jId] = true;
        else if (jNum) tombIds['fi-ob-' + jNum.replace(/[^a-zA-Z0-9_-]/g, '')] = true;
        removed++;
        return false;
      }
      return true;
    });

    if (removed > 0 || targetId) {
      Object.keys(tombIds).forEach(function (tid) {
        if (s.deletedFiOutboundIds.indexOf(tid) === -1) s.deletedFiOutboundIds.push(tid);
        if (pendingDeletedFiOutboundIds.indexOf(tid) === -1) pendingDeletedFiOutboundIds.push(tid);
        delete dirtyFiOutboundIds[tid];
      });
      if (s.deletedFiOutboundIds.length > 1000) {
        s.deletedFiOutboundIds = s.deletedFiOutboundIds.slice(-1000);
      }
    }
    return removed;
  }

  function markFiOutboundDirty(job) {
    if (!job || !job.id) return job;
    job.updatedAt = Math.max(nowMs(), (Number(job.updatedAt) || 0) + 1);
    dirtyFiOutboundIds[job.id] = job.updatedAt;
    return job;
  }

  function getFiOutboundQueue(stateOverride) {
    var s = stateOverride || getState();
    return Array.isArray(s.fiOutboundQueue) ? s.fiOutboundQueue : [];
  }

  function claimFiOutboundJob(jobId, opts) {
    var s = getState();
    s.fiOutboundQueue = Array.isArray(s.fiOutboundQueue) ? s.fiOutboundQueue : [];
    var actor = getActiveEmployee();
    var now = nowMs();
    var staleMs = 45 * 60000;
    var options = opts || {};
    var cityFilter = String(options.city || 'All').trim();
    var searchQ = String(options.search || '').trim().toLowerCase();

    var target = null;
    if (jobId) {
      target = s.fiOutboundQueue.find(function (j) { return j && j.id === jobId; }) || null;
    } else {
      target = s.fiOutboundQueue.find(function (j) {
        if (!j || !j.jobNumber) return false;
        if (!j.isArsFeatured && !j.isBatchImported && !isCaliforniaAssignedCityRow(j.streetAddress, j.assignedCity)) return false;
        if (cityFilter && cityFilter !== 'All' && String(j.assignedCity || '').trim() !== cityFilter) return false;
        if (searchQ) {
          var hay = [j.jobNumber, j.homeowner, j.assignedCity, j.streetAddress, j.company, j.jobType, j.tagName].join(' ').toLowerCase();
          if (hay.indexOf(searchQ) === -1) return false;
        }
        var calls = Number(j.numberOfCalls || 0);
        if (calls > 0) return false;
        var st = String(j.queueStatus || 'Queued');
        if (st === 'Queued') return true;
        if (st === 'In Progress') {
          if (j.claimedById === actor.id) return true;
          return (now - (Number(j.claimedAt) || 0)) > staleMs;
        }
        return false;
      }) || null;
    }
    if (!target) return { ok: false, error: 'No queued California 0-call jobs match this filter.' };

    s.fiOutboundQueue.forEach(function (j) {
      if (j && j.id !== target.id && j.queueStatus === 'In Progress' && j.claimedById === actor.id) {
        j.queueStatus = 'Queued';
        j.claimedById = '';
        j.claimedByName = '';
        j.claimedAt = 0;
        markFiOutboundDirty(j);
      }
    });

    target.queueStatus = 'In Progress';
    target.claimedById = actor.id;
    target.claimedByName = actor.name;
    target.claimedAt = now;
    markFiOutboundDirty(target);
    recordArsWorkspaceAccess({ employeeId: actor.id, employeeName: actor.name, silent: true });
    emitAction('claimFiOutbound', target.jobNumber + ' (' + target.assignedCity + ')');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, job: target };
  }

  function releaseFiOutboundJob(jobId) {
    var s = getState();
    var target = (s.fiOutboundQueue || []).find(function (j) { return j && j.id === jobId; });
    if (!target) return false;
    target.queueStatus = Number(target.numberOfCalls || 0) > 0 ? (target.lastDisposition || 'Completed') : 'Queued';
    target.claimedById = '';
    target.claimedByName = '';
    target.claimedAt = 0;
    markFiOutboundDirty(target);
    emitAction('releaseFiOutbound', target.jobNumber);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return true;
  }

  function completeFiOutboundJob(jobId, payload) {
    var s = getState();
    var target = (s.fiOutboundQueue || []).find(function (j) { return j && j.id === jobId; });
    if (!target) return { ok: false, error: 'ARS Outbound job not found.' };
    var p = payload || {};
    var actor = getActiveEmployee();
    var now = nowMs();
    var disp = String(p.disposition || 'Voicemail Left').trim() || 'Voicemail Left';
    var isUnsuccessfulCall = /^(Voicemail Left|No Voicemail Setup|Busy \/ Dropped|VM \+ Text Sent|No Answer)$/i.test(disp);
    var shouldIncrementCall = disp !== 'Portal Blocked' && disp !== 'Scheduled by Other' && disp !== 'Mail Certified Letter';
    var nextCalls = shouldIncrementCall ? Math.max(1, (Number(target.numberOfCalls) || 0) + 1) : Number(target.numberOfCalls || 0);
    var hitCertifiedMail = disp === 'Mail Certified Letter' || (isUnsuccessfulCall && nextCalls >= 3);
    var finalStatus = disp === 'Mail Certified Letter' ? 'Mail Certified Letter' : (hitCertifiedMail ? 'Certified Mail' : disp);
    var noteStr = String(p.callNote || '').trim();
    var schedDate = String(p.scheduledDate || '').trim();
    var handlingSec = Math.max(0, Math.round(Number(p.handlingSec) || 0));

    target.numberOfCalls = nextCalls;
    target.queueStatus = finalStatus;
    target.lastDisposition = disp;
    target.scheduledDate = schedDate || target.scheduledDate || '';
    if (schedDate && disp === 'Scheduled') target.schedDate = schedDate;
    target.callNote = noteStr;
    target.textlineSent = Boolean(p.textlineSent);
    if (p.tenantName !== undefined || p.tenantPhone !== undefined) {
      target.tenant = {
        name: String(p.tenantName || (target.tenant && target.tenant.name) || '').trim(),
        phone: String(p.tenantPhone || (target.tenant && target.tenant.phone) || '').trim()
      };
    }
    if (p.decodedQrUrl) target.decodedQrUrl = String(p.decodedQrUrl).trim();
    if (p.verifiedEmail) target.email = String(p.verifiedEmail).trim();
    target.dispositionHistory = Array.isArray(target.dispositionHistory) ? target.dispositionHistory : [];
    target.dispositionHistory.unshift({
      at: now,
      agentId: actor.id,
      agentName: actor.name,
      disposition: disp,
      status: finalStatus,
      callNumber: nextCalls,
      note: noteStr
    });
    target.handlingSec = handlingSec;
    target.completedById = actor.id;
    target.completedByName = actor.name;
    target.completedAt = now;
    target.claimedById = '';
    target.claimedByName = '';
    target.claimedAt = 0;
    markFiOutboundDirty(target);

    // Record ARS Outbound telemetry (Daily Quota + Hourly Velocity + RingCentral ping)
    s.fiArsOutbound = (s.fiArsOutbound && typeof s.fiArsOutbound === 'object')
      ? s.fiArsOutbound
      : { dailyTarget: 25, sessionDispositions: [], rcLastPingAt: now, geminiPortalGuideCache: {} };
    s.fiArsOutbound.sessionDispositions = Array.isArray(s.fiArsOutbound.sessionDispositions) ? s.fiArsOutbound.sessionDispositions : [];
    s.fiArsOutbound.sessionDispositions.push({
      at: now,
      jobNumber: target.jobNumber,
      disposition: disp,
      agentId: actor.id,
      dateKey: Solari.Time.getDateKeyInZone(now, 'America/Los_Angeles')
    });
    if (s.fiArsOutbound.sessionDispositions.length > 500) {
      s.fiArsOutbound.sessionDispositions = s.fiArsOutbound.sessionDispositions.slice(-500);
    }
    s.fiArsOutbound.rcLastPingAt = now;
    recordArsWorkspaceAccess({ employeeId: actor.id, employeeName: actor.name, silent: true });

    var logEntry = addWorkspaceLog({
      workflowId: 'ipermit-final-inspection',
      subWorkflow: 'outbound',
      fiTrack: 'ars-outbound',
      caseNumber: target.jobNumber,
      jobNumber: target.jobNumber,
      homeownerName: target.homeowner || '',
      address: target.streetAddress || '',
      phoneNumber: String(p.tenantPhone || target.phone || '').trim(),
      email: String(p.verifiedEmail || target.email || '').trim(),
      contractorCode: String(target.contractorId || '').trim(),
      company: String(target.company || '').trim(),
      permitNumber: String(target.permitNumber || '').trim(),
      municipality: (target.assignedCity || '') + (target.homeowner ? (' · ' + target.homeowner) : ''),
      status: finalStatus,
      disposition: disp,
      schedulingChannel: 'Phone Scheduling',
      jobSource: 'iPermit Pro Queue',
      inspectionType: target.jobType || 'Mechanical Final',
      preferredDate: schedDate || '',
      handlingSec: handlingSec,
      numberOfCalls: nextCalls,
      textlineSent: Boolean(p.textlineSent),
      queueJobId: target.id,
      notes: '[ARS Outbound · Call #' + nextCalls + '] ' + (schedDate ? ('Date: ' + schedDate + ' · ') : '') + (p.textlineSent ? 'Textline SMS ✓ · ' : '') + (noteStr || target.company || ''),
      agentId: actor.id,
      agentName: actor.name
    }, { skipPush: true });

    removeCompletedFromFiOutboundQueue(s, target.id, target.jobNumber);

    emitAction('completeFiOutbound', target.jobNumber + ' -> ' + finalStatus + ' (Calls: ' + nextCalls + ')');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, job: target, logEntry: logEntry, hitCertifiedMail: hitCertifiedMail };
  }

  function updateFiOutboundJobMeta(jobId, patch) {
    var s = getState();
    var target = (s.fiOutboundQueue || []).find(function (j) { return j && j.id === jobId; });
    if (!target || !patch || typeof patch !== 'object') return null;
    if (patch.decodedQrUrl !== undefined) target.decodedQrUrl = String(patch.decodedQrUrl || '').trim();
    if (patch.hasQrPermit !== undefined) target.hasQrPermit = Boolean(patch.hasQrPermit);
    if (patch.jurisdictionOverride !== undefined) target.jurisdictionOverride = patch.jurisdictionOverride || null;
    if (patch.tenant !== undefined && patch.tenant) {
      target.tenant = {
        name: String(patch.tenant.name || '').trim(),
        phone: String(patch.tenant.phone || '').trim()
      };
    }
    if (patch.phone !== undefined) target.phone = String(patch.phone || '').trim();
    if (patch.email !== undefined) target.email = String(patch.email || '').trim();
    if (patch.permitNumber !== undefined) target.permitNumber = String(patch.permitNumber || '').trim();
    if (patch.authCode !== undefined) target.authCode = String(patch.authCode || '').trim();
    markFiOutboundDirty(target);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return target;
  }

  function importArsBatchRows(parsedRows, opts) {
    var s = getState();
    s.fiOutboundQueue = Array.isArray(s.fiOutboundQueue) ? s.fiOutboundQueue : [];
    var skipExcluded = !(opts && opts.includeExcluded);
    var updateExisting = opts && opts.updateExisting !== undefined ? Boolean(opts.updateExisting) : true;
    var existingByJob = {};
    s.fiOutboundQueue.forEach(function (j) {
      if (j && j.jobNumber) existingByJob[String(j.jobNumber).trim()] = j;
    });
    var added = 0;
    var updated = 0;
    var skippedDup = 0;
    var skippedExcluded = 0;
    var nowImp = nowMs();

    var upsertFields = [
      'homeowner', 'streetAddress', 'assignedCity', 'state', 'zip', 'cityType',
      'phone', 'email', 'company', 'contractorId', 'jobType', 'permitsUploaded',
      'permitNumber', 'authCode', 'duplicateOf', 'priorFailedAccountId',
      'isDuplicateAccount', 'requirement', 'permitStatus', 'hersStatus',
      'schedulingStatus', 'mailingStatus', 'inspectionStatus', 'permitAssignee',
      'runnerOnPermit', 'airtableLogin', 'inspAssignee', 'fuAssignee', 'tagName',
      'reminderDate', 'permitExpiredDate', 'schedDate', 'result', 'lastNoteDate',
      'lastNote', 'decodedQrUrl', 'detectedJurisdiction'
    ];

    (parsedRows || []).forEach(function (r) {
      if (!r || !r.jobNumber) return;
      if (skipExcluded && (r.exclusionReason || isExcludedRiversideRow(r))) {
        skippedExcluded++;
        return;
      }
      var candObId = 'fi-ob-' + String(r.jobNumber).replace(/[^a-zA-Z0-9_-]/g, '');
      if (!(opts && opts.reimportCompleted) && Array.isArray(s.deletedFiOutboundIds) && s.deletedFiOutboundIds.indexOf(candObId) !== -1) {
        skippedDup++;
        return;
      }
      var existing = existingByJob[r.jobNumber];
      if (existing) {
        if (!updateExisting) {
          skippedDup++;
          return;
        }
        upsertFields.forEach(function (k) {
          var v = r[k];
          if (v === undefined || v === null) return;
          if (typeof v === 'string' && !v.trim()) return;
          if (Array.isArray(v) && !v.length) return;
          if (typeof v === 'boolean' && !v) return;
          existing[k] = v;
        });
        if (r.hasQrPermit) existing.hasQrPermit = true;
        if (r.tenant && (r.tenant.name || r.tenant.phone)) {
          existing.tenant = {
            name: r.tenant.name || (existing.tenant && existing.tenant.name) || '',
            phone: r.tenant.phone || (existing.tenant && existing.tenant.phone) || ''
          };
        }
        if (Number(r.fails || 0) > Number(existing.fails || 0)) existing.fails = Number(r.fails);
        // Preserve agent call history & disposition progress; never downgrade call count
        existing.numberOfCalls = Math.max(Number(existing.numberOfCalls || 0), Number(r.numberOfCalls || 0));
        existing.isBatchImported = true;
        existing.updatedAt = nowImp;
        dirtyFiOutboundIds[existing.id] = nowImp;
        updated++;
        return;
      }
      var item = Object.assign({
        id: 'fi-ob-' + String(r.jobNumber).replace(/[^a-zA-Z0-9_-]/g, ''),
        duplicateOf: '',
        cityType: 'Online',
        requirement: 'Standard, ladder: no',
        permitStatus: 'Issued',
        hersStatus: '',
        schedulingStatus: '',
        mailingStatus: 'Emailed',
        inspectionStatus: 'Pending',
        reminderDate: '',
        permitExpiredDate: '',
        permitAssignee: '',
        inspAssignee: '',
        fuAssignee: '',
        schedDate: '',
        fails: 0,
        result: '',
        lastNoteDate: '',
        lastNote: '',
        scheduledDate: '',
        callNote: '',
        textlineSent: false,
        claimedById: '',
        claimedByName: '',
        claimedAt: 0,
        completedById: '',
        completedByName: '',
        completedAt: 0,
        handlingSec: 0,
        isBatchImported: true,
        updatedAt: nowImp
      }, r);
      existingByJob[r.jobNumber] = item;
      s.fiOutboundQueue.unshift(item);
      dirtyFiOutboundIds[item.id] = nowImp;
      added++;
    });

    if (added > 0 || updated > 0) {
      s.fiOutboundSeedCleared = false;
      emitAction('importArsBatch', added + ' added, ' + updated + ' updated in ARS Outbound');
      notifyListeners();
      if (isCloudSyncEnabled()) pushStateToCloud();
    }
    return {
      ok: true,
      added: added,
      updated: updated,
      skippedDup: skippedDup,
      skippedExcluded: skippedExcluded,
      total: s.fiOutboundQueue.length
    };
  }

  function pingArsRingCentral() {
    var s = getState();
    s.fiArsOutbound = (s.fiArsOutbound && typeof s.fiArsOutbound === 'object')
      ? s.fiArsOutbound
      : { dailyTarget: 25, sessionDispositions: [], rcLastPingAt: Date.now(), geminiPortalGuideCache: {} };
    s.fiArsOutbound.rcLastPingAt = Date.now();
    notifyListeners();
    return s.fiArsOutbound.rcLastPingAt;
  }

  function recordArsWorkspaceAccess(opts) {
    var s = getState();
    var o = opts || {};
    var actor = getActiveEmployee() || {};
    var empId = String(o.employeeId || actor.id || '').trim();
    var empName = String(o.employeeName || actor.name || '').trim();
    if (!empId && !empName) return null;
    var now = nowMs();
    var dk = Solari.Time.getDateKeyInZone(now, 'America/Los_Angeles');
    s.fiArsOutbound = (s.fiArsOutbound && typeof s.fiArsOutbound === 'object')
      ? s.fiArsOutbound
      : { dailyTarget: 25, sessionDispositions: [], workspaceSessions: [], rcLastPingAt: now, geminiPortalGuideCache: {} };
    if (!Array.isArray(s.fiArsOutbound.workspaceSessions)) s.fiArsOutbound.workspaceSessions = [];
    var existing = s.fiArsOutbound.workspaceSessions.find(function (ws) {
      return ws && String(ws.employeeId || '') === empId && ws.dateKey === dk;
    });
    var shouldPush = false;
    if (existing) {
      var prevLast = Number(existing.lastActiveAt || 0);
      existing.lastActiveAt = Math.max(prevLast, now);
      if (empName && !existing.employeeName) existing.employeeName = empName;
      if ((now - prevLast) > 300000) shouldPush = true;
    } else {
      existing = {
        employeeId: empId,
        employeeName: empName || 'Specialist',
        dateKey: dk,
        enteredAt: now,
        lastActiveAt: now
      };
      s.fiArsOutbound.workspaceSessions.push(existing);
      if (s.fiArsOutbound.workspaceSessions.length > 400) {
        s.fiArsOutbound.workspaceSessions = s.fiArsOutbound.workspaceSessions.slice(-400);
      }
      shouldPush = true;
    }
    if (!o.silent && shouldPush && isCloudSyncEnabled()) {
      pushStateToCloud();
    }
    return existing;
  }

  function getArsOutboundTelemetry() {
    var s = getState();
    var cfg = (s.fiArsOutbound && typeof s.fiArsOutbound === 'object')
      ? s.fiArsOutbound
      : { dailyTarget: 25, sessionDispositions: [], rcLastPingAt: Date.now(), geminiPortalGuideCache: {} };
    var now = nowMs();
    var todayPt = Solari.Time.getDateKeyInZone(now, 'America/Los_Angeles');
    var todayList = (cfg.sessionDispositions || []).filter(function (d) { return d && d.dateKey === todayPt; });
    var dailyCount = todayList.length;
    var lastHourCount = todayList.filter(function (d) { return (now - Number(d.at || 0)) <= 3600000; }).length;
    var velocity = 0;
    if (todayList.length >= 2) {
      var firstTs = Number(todayList[0].at || now);
      var spanHrs = Math.max(0.25, (now - firstTs) / 3600000);
      velocity = Math.round((todayList.length / spanHrs) * 10) / 10;
    } else if (lastHourCount > 0) {
      velocity = lastHourCount;
    }
    var certMailCount = (s.fiOutboundQueue || []).filter(function (j) {
      return j && (j.queueStatus === 'Certified Mail' || j.queueStatus === 'Mail Certified Letter' || (Number(j.numberOfCalls || 0) >= 3 && j.queueStatus !== 'Scheduled' && j.queueStatus !== 'Scheduled by Other'));
    }).length;
    return {
      dailyTarget: Number(cfg.dailyTarget || 25),
      dailyCount: dailyCount,
      velocityPerHr: velocity,
      certMailCount: certMailCount,
      rcLastPingAt: Number(cfg.rcLastPingAt || Date.now()),
      geminiPortalGuideCache: cfg.geminiPortalGuideCache || {}
    };
  }

  function saveArsGeminiPortalGuide(jurisdictionKey, guideObj) {
    var key = String(jurisdictionKey || '').trim().toLowerCase();
    if (!key || !guideObj) return false;
    var s = getState();
    s.fiArsOutbound = (s.fiArsOutbound && typeof s.fiArsOutbound === 'object')
      ? s.fiArsOutbound
      : { dailyTarget: 25, sessionDispositions: [], rcLastPingAt: Date.now(), geminiPortalGuideCache: {} };
    s.fiArsOutbound.geminiPortalGuideCache = s.fiArsOutbound.geminiPortalGuideCache || {};
    var actor = getActiveEmployee();
    s.fiArsOutbound.geminiPortalGuideCache[key] = Object.assign({}, guideObj, {
      lastUpdated: nowMs(),
      verifiedBy: guideObj.verified ? (actor ? actor.name : 'QA Specialist') : (guideObj.verifiedBy || '')
    });
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return true;
  }

  function normalizePortalGuideKey(city, state) {
    var c = String(city || '').replace(/\(.*?\)/g, '').trim();
    var s = String(state || '').trim();
    if (!c) return '';
    // If city already includes a comma (e.g. "Beverly Hills, CA"), keep it normalized
    if (c.indexOf(',') !== -1) {
      return c.toLowerCase().replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ');
    }
    return (c + (s ? (', ' + s) : '')).toLowerCase().replace(/\s+/g, ' ');
  }

  function askGeminiPortalNav(payload) {
    var ctx = payload || {};
    if (!isCloudSyncEnabled()) {
      var fbOff = (Solari.ArsOutbound && Solari.ArsOutbound.buildFallbackPortalGuide)
        ? Solari.ArsOutbound.buildFallbackPortalGuide(ctx)
        : { usedGemini: false, steps: [], searchTips: [], caveats: [] };
      return Promise.resolve(Object.assign({ ok: true }, fbOff));
    }
    // Reuse live Worker Gemini endpoint (/api/ai/fi-guidebook-scan) with mode:'portal_nav'
    var noteParts = [];
    if (ctx.mustDo) noteParts.push('MUST DO: ' + ctx.mustDo);
    if (ctx.cityStep) noteParts.push('City Step: ' + ctx.cityStep);
    if (ctx.contractorStep) noteParts.push('Contractor Step: ' + ctx.contractorStep);
    if (ctx.howToSchedule) noteParts.push('How to Schedule: ' + ctx.howToSchedule);
    if (ctx.blueBookNotes) noteParts.push('Blue Book Notes: ' + ctx.blueBookNotes);
    if (ctx.contractorNotes) noteParts.push('Contractor Guide Notes: ' + ctx.contractorNotes);
    if (ctx.schedulingMethod) noteParts.push('Scheduling Channel: ' + ctx.schedulingMethod);
    var promptProse = [
      'TASK: Provide exact step-by-step municipal portal navigation instructions to schedule a Final Inspection.',
      'Jurisdiction: ' + [ctx.city || '', ctx.county || '', ctx.state || ''].filter(Boolean).join(', '),
      'Final Scheduling Portal URL: ' + (ctx.finalSchedulingPortalUrl || 'Unknown'),
      'Permit / Inspection Type: ' + (ctx.permitType || 'Final Inspection'),
      'Contractor ID: ' + (ctx.contractorId || 'Standard'),
      noteParts.length ? noteParts.join('\n') : 'Standard municipal portal scheduling',
      'Include: numbered click path, address stripping tips, parcel search fallback, runner login check, and Issued-vs-Receipt verification.'
    ].join('\n');

    return cloudFetchJson('/api/ai/fi-guidebook-scan', 'POST', {
      city: ctx.city || '',
      state: ctx.state || '',
      contractorCode: ctx.contractorId || '',
      inspectionType: ctx.permitType || 'Final Inspection',
      prose: promptProse,
      mode: 'portal_nav',
      portalUrl: ctx.finalSchedulingPortalUrl || '',
      permitType: ctx.permitType || ''
    }).then(function (res) {
      var fb = (Solari.ArsOutbound && Solari.ArsOutbound.buildFallbackPortalGuide)
        ? Solari.ArsOutbound.buildFallbackPortalGuide(ctx)
        : { steps: [], searchTips: [], caveats: [] };
      var directSteps = (res && Array.isArray(res.steps)) ? res.steps.filter(Boolean) : [];
      var directTips = (res && Array.isArray(res.searchTips)) ? res.searchTips.filter(Boolean) : [];
      var directCaveats = (res && Array.isArray(res.caveats)) ? res.caveats.filter(Boolean) : [];
      if (directSteps.length) {
        return {
          ok: true,
          usedGemini: Boolean(res && res.usedGemini),
          model: (res && res.model) || '',
          source: (res && res.usedGemini) ? 'Gemini AI + Airtable Guidebook' : 'Blue Book Playbook',
          steps: directSteps,
          searchTips: directTips.length ? directTips : fb.searchTips,
          caveats: directCaveats.length ? directCaveats : fb.caveats
        };
      }
      var aiAlerts = (res && Array.isArray(res.alerts)) ? res.alerts : [];
      var aiSteps = aiAlerts.map(function (a) {
        return (a.title ? (a.title + ': ') : '') + (a.excerpt || a.detail || a.requiredAction || '');
      }).filter(Boolean);
      return {
        ok: true,
        usedGemini: Boolean(res && res.usedGemini),
        source: (res && res.usedGemini) ? 'Gemini AI + Blue Book' : 'Blue Book Playbook',
        steps: aiSteps.length >= 2 ? aiSteps.concat(fb.steps.slice(0, 3)) : fb.steps,
        searchTips: fb.searchTips,
        caveats: fb.caveats
      };
    }).catch(function () {
      var fbErr = (Solari.ArsOutbound && Solari.ArsOutbound.buildFallbackPortalGuide)
        ? Solari.ArsOutbound.buildFallbackPortalGuide(ctx)
        : { usedGemini: false, steps: [], searchTips: [], caveats: [] };
      return Object.assign({ ok: true }, fbErr);
    });
  }

  function requeueFiOutboundJob(jobId) {
    var s = getState();
    var target = (s.fiOutboundQueue || []).find(function (j) { return j && j.id === jobId; });
    if (!target) return false;
    target.queueStatus = 'Queued';
    target.claimedById = '';
    target.claimedByName = '';
    target.claimedAt = 0;
    if (Number(target.numberOfCalls || 0) === 0) {
      target.completedAt = 0;
      target.completedById = '';
      target.completedByName = '';
    }
    markFiOutboundDirty(target);
    emitAction('requeueFiOutbound', target.jobNumber);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return true;
  }

  function importFiOutboundRows(rawRows) {
    var s = getState();
    s.fiOutboundQueue = Array.isArray(s.fiOutboundQueue) ? s.fiOutboundQueue : [];
    var existingByJob = {};
    s.fiOutboundQueue.forEach(function (j) {
      if (j && j.jobNumber) existingByJob[String(j.jobNumber).trim()] = j;
    });
    var added = 0;
    var skippedNonZero = 0;
    var skippedNonCa = 0;
    var skippedNoCity = 0;
    var skippedDup = 0;
    var nowImp = nowMs();

    (rawRows || []).forEach(function (row) {
      if (!row || typeof row !== 'object') return;
      var jobNumber = String(row.jobNumber || row['Job Number'] || row.jobId || '').trim();
      if (!jobNumber) return;
      var callsRaw = String(row.numberOfCalls !== undefined ? row.numberOfCalls : (row['Number of Calls'] !== undefined ? row['Number of Calls'] : '0')).trim();
      if (callsRaw !== '0') {
        skippedNonZero++;
        return;
      }
      var streetAddr = String(row.streetAddress || row['Street Address'] || '').trim();
      var assignedCity = String(row.assignedCity || row['Assigned City'] || '').trim();
      if (!/,\s*CA(\s+\d{5}(-\d{4})?)?\b/i.test(streetAddr) || (assignedCity && NON_CA_STATE_SUFFIX_RE.test(assignedCity))) {
        skippedNonCa++;
        return;
      }
      if (!assignedCity) {
        skippedNoCity++;
        return;
      }
      if (existingByJob[jobNumber]) {
        skippedDup++;
        return;
      }
      var cleanAddr = streetAddr.replace(/,\s*,\s*/g, ', ').replace(/\s+/g, ' ').trim();
      var item = {
        id: 'fi-ob-' + jobNumber.replace(/[^a-zA-Z0-9_-]/g, ''),
        jobNumber: jobNumber,
        duplicateOf: String(row.duplicateOf || row['Duplicate Of'] || '').trim(),
        streetAddress: cleanAddr,
        assignedCity: assignedCity,
        cityType: String(row.cityType || row['City Type'] || '').trim(),
        homeowner: String(row.homeowner || row['Homowner'] || row['Homeowner'] || '').trim(),
        company: String(row.company || row['Company Name'] || '').trim(),
        jobType: String(row.jobType || row['Job Type'] || '').trim(),
        requirement: String(row.requirement || row['Requirement'] || '').replace(/^,\s*/, '').trim(),
        permitStatus: String(row.permitStatus || row['Permit Status'] || '').trim(),
        hersStatus: String(row.hersStatus || row['HERS Status'] || '').trim(),
        schedulingStatus: String(row.schedulingStatus || row['Scheduling Status'] || '').trim(),
        mailingStatus: String(row.mailingStatus || row['Mailing Status'] || '').trim(),
        inspectionStatus: String(row.inspectionStatus || row['Inspection Status'] || '').trim(),
        tagName: String(row.tagName || row['Tag Name'] || '').trim(),
        reminderDate: String(row.reminderDate || row['Reminder Date'] || '').trim(),
        permitExpiredDate: String(row.permitExpiredDate || row['Permit Expired Date'] || '').trim(),
        permitAssignee: String(row.permitAssignee || row['Permit Assignee'] || '').replace(/\s+/g, ' ').trim(),
        inspAssignee: String(row.inspAssignee || row['Insp Assignee'] || '').replace(/\s+/g, ' ').trim(),
        fuAssignee: String(row.fuAssignee || row['FU Assignee'] || '').replace(/\s+/g, ' ').trim(),
        schedDate: String(row.schedDate || row['Sched Date'] || '').trim(),
        fails: Number(row.fails !== undefined ? row.fails : (row['Fails'] || 0)) || 0,
        result: String(row.result || row['Result'] || '').trim(),
        lastNoteDate: String(row.lastNoteDate || row['Last Note Date'] || '').trim(),
        lastNote: String(row.lastNote || row['Last Note'] || '').trim().slice(0, 300),
        numberOfCalls: 0,
        queueStatus: 'Queued',
        scheduledDate: '',
        callNote: '',
        textlineSent: false,
        claimedById: '',
        claimedByName: '',
        claimedAt: 0,
        completedById: '',
        completedByName: '',
        completedAt: 0,
        handlingSec: 0,
        updatedAt: nowImp
      };
      existingByJob[jobNumber] = item;
      s.fiOutboundQueue.unshift(item);
      dirtyFiOutboundIds[item.id] = nowImp;
      added++;
    });

    if (added > 0) {
      s.fiOutboundSeedCleared = false;
      emitAction('importFiOutbound', added + ' CA 0-call rows imported');
      notifyListeners();
      if (isCloudSyncEnabled()) pushStateToCloud();
    }
    return {
      ok: true,
      added: added,
      skippedNonZero: skippedNonZero,
      skippedNonCa: skippedNonCa,
      skippedNoCity: skippedNoCity,
      skippedDup: skippedDup,
      total: s.fiOutboundQueue.length
    };
  }

  function slugifyChannelName(raw) {
    return String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/^#+/, '')
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);
  }

  function canUserAccessChannel(ch, empId) {
    if (!ch) return false;
    var s = getState();
    var targetId = empId || (getActiveEmployee() && getActiveEmployee().id) || '';
    if (!targetId) return false;
    var hasExplicitMembers = Array.isArray(ch.memberIds) && ch.memberIds.length > 0;
    if (ch.leadOnly && !hasExplicitMembers) {
      var targetEmp = (s.employees || []).find(function (e) { return e && e.id === targetId; });
      if (!targetEmp) return false;
      var active = getActiveEmployee();
      var roles = (s.rolePreview && active && targetEmp.id === active.id)
        ? [s.rolePreview]
        : (Array.isArray(targetEmp.roles) && targetEmp.roles.length ? targetEmp.roles : [targetEmp.role]);
      return roles.some(function (r) {
        return ['CEO', 'Admin', 'Executive', 'Director', 'HR', 'Manager', 'Supervisor'].indexOf(r) !== -1;
      });
    }
    if (ch.isPrivate) {
      if (ch.createdBy && ch.createdBy === targetId) return true;
      return Boolean(Array.isArray(ch.memberIds) && ch.memberIds.indexOf(targetId) !== -1);
    }
    return true;
  }

  function getChatChannels() {
    var s = getState();
    s.chatChannels = Array.isArray(s.chatChannels) ? s.chatChannels : [];
    return s.chatChannels;
  }

  function createChatChannel(payload) {
    var s = getState();
    s.chatChannels = Array.isArray(s.chatChannels) ? s.chatChannels : [];
    var slug = slugifyChannelName(payload && (payload.slug || payload.name));
    if (!slug) return null;
    var existing = s.chatChannels.find(function (c) {
      return c && ((payload && payload.slackChannelId && c.slackChannelId === payload.slackChannelId) || c.slug === slug);
    });
    if (existing) {
      if (payload && payload.topic) existing.topic = String(payload.topic).slice(0, 180);
      if (payload && payload.description) existing.description = String(payload.description).slice(0, 260);
      if (payload && payload.slackChannelId && !existing.slackChannelId) existing.slackChannelId = payload.slackChannelId;
      notifyListeners();
      return existing;
    }
    var active = getActiveEmployee();
    var ch = {
      id: (payload && payload.id) || uid('ch'),
      slug: slug,
      name: String((payload && payload.name) || slug).trim().replace(/^#+/, '') || slug,
      description: String((payload && payload.description) || '').trim().slice(0, 260),
      topic: String((payload && payload.topic) || '').trim().slice(0, 180),
      isPrivate: Boolean(payload && payload.isPrivate),
      leadOnly: Boolean(payload && payload.leadOnly),
      memberIds: Array.isArray(payload && payload.memberIds)
        ? Array.from(new Set([active ? active.id : ''].concat(payload.memberIds).filter(Boolean)))
        : (active ? [active.id] : []),
      slackChannelId: (payload && payload.slackChannelId) || '',
      source: (payload && payload.source) || 'solari',
      createdBy: active ? active.id : '',
      createdAt: (payload && payload.createdAt) || nowMs()
    };
    s.chatChannels.push(ch);
    emitAction('chatChannel', '#' + ch.slug);
    notifyListeners();
    broadcastCrossWindowSync('chat-channel-created', { slug: ch.slug });
    return ch;
  }

  function getChannelMembers(channelSlug) {
    var s = getState();
    var emps = s.employees || [];
    var ch = (s.chatChannels || []).find(function (c) { return c && c.slug === channelSlug; });
    if (!ch) return [];
    if (ch.slug === 'general' && (!Array.isArray(ch.memberIds) || ch.memberIds.length === 0)) {
      return emps.slice();
    }
    if (ch.slug === 'leadership' && (!Array.isArray(ch.memberIds) || ch.memberIds.length === 0)) {
      return emps.filter(function (e) {
        var r = Array.isArray(e.roles) ? e.roles : [e.role];
        return r.some(function (x) {
          return ['CEO', 'Admin', 'Executive', 'Director', 'HR', 'Manager', 'Supervisor'].indexOf(x) !== -1;
        });
      });
    }
    var idSet = {};
    (ch.memberIds || []).forEach(function (id) { idSet[id] = true; });
    return emps.filter(function (e) { return Boolean(idSet[e.id]); });
  }

  function addMembersToChannel(channelSlug, employeeIds, options) {
    var opts = options || {};
    var s = getState();
    var ch = (s.chatChannels || []).find(function (c) { return c && c.slug === channelSlug; });
    if (!ch) return { ok: false, error: 'Channel not found.' };
    var ids = Array.isArray(employeeIds) ? employeeIds.filter(Boolean) : [];
    if (!ids.length) return { ok: false, error: 'Select at least one employee to add.' };

    // Hydrate implicit defaults before mutating memberIds
    if (!Array.isArray(ch.memberIds) || ch.memberIds.length === 0) {
      ch.memberIds = getChannelMembers(channelSlug).map(function (e) { return e.id; });
    }
    var active = getActiveEmployee();
    if (active && ch.memberIds.indexOf(active.id) === -1) {
      ch.memberIds.push(active.id);
    }

    var addedEmps = [];
    ids.forEach(function (empId) {
      var emp = (s.employees || []).find(function (e) { return e && e.id === empId; });
      if (!emp) return;
      if (ch.memberIds.indexOf(emp.id) === -1) {
        ch.memberIds.push(emp.id);
        addedEmps.push(emp);
      }
    });

    if (!addedEmps.length) {
      return { ok: true, addedCount: 0, channel: ch };
    }

    var actorName = (active && active.name) || 'Admin';
    var namesStr = addedEmps.map(function (e) { return e.name; }).join(', ');
    var ts = nowMs();

    if (!opts.silent) {
      s.chatMessages = s.chatMessages || [];
      s.chatMessages.push({
        id: uid('msg-sys'),
        channel: ch.slug,
        fromId: active ? active.id : 'system',
        fromName: actorName,
        fromInitials: (active && active.initials) || 'SY',
        toId: '',
        parentId: '',
        isSystem: true,
        text: actorName + ' added ' + namesStr + ' to #' + ch.name,
        reactions: [],
        isPinned: false,
        source: 'solari',
        at: ts
      });

      s.notifications = s.notifications || [];
      addedEmps.forEach(function (emp) {
        if (active && emp.id === active.id) return;
        s.notifications.unshift({
          id: uid('notif-chadd'),
          employeeId: emp.id,
          channel: 'Team Chat Mention',
          isMention: true,
          chatChannel: ch.slug,
          fromId: active ? active.id : 'system',
          fromName: actorName,
          title: actorName + ' added you to #' + ch.name,
          message: 'You were added to #' + ch.name + (ch.topic ? (' — ' + ch.topic) : ''),
          at: ts,
          read: false
        });
      });
    }

    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: active ? active.id : '',
      action: 'Channel Members Added',
      detail: 'Added ' + namesStr + ' to #' + ch.name,
      actor: actorName,
      at: ts
    });

    emitAction('chatMembers', '+ ' + addedEmps.length + ' in #' + ch.name);
    notifyListeners();
    broadcastCrossWindowSync('chat-members-updated', { slug: ch.slug });
    return { ok: true, addedCount: addedEmps.length, addedEmployees: addedEmps, channel: ch };
  }

  function removeMemberFromChannel(channelSlug, employeeId) {
    var s = getState();
    var ch = (s.chatChannels || []).find(function (c) { return c && c.slug === channelSlug; });
    if (!ch) return { ok: false, error: 'Channel not found.' };
    if (ch.slug === 'general') return { ok: false, error: 'Cannot remove members from #general.' };
    if (!Array.isArray(ch.memberIds) || ch.memberIds.length === 0) {
      ch.memberIds = getChannelMembers(channelSlug).map(function (e) { return e.id; });
    }
    var targetEmp = (s.employees || []).find(function (e) { return e && e.id === employeeId; });
    var before = ch.memberIds.length;
    ch.memberIds = ch.memberIds.filter(function (id) { return id !== employeeId; });
    if (ch.memberIds.length === before) return { ok: false, error: 'Employee is not a member.' };

    var active = getActiveEmployee();
    var actorName = (active && active.name) || 'Admin';
    s.chatMessages = s.chatMessages || [];
    s.chatMessages.push({
      id: uid('msg-sys'),
      channel: ch.slug,
      fromId: active ? active.id : 'system',
      fromName: actorName,
      fromInitials: (active && active.initials) || 'SY',
      toId: '',
      parentId: '',
      isSystem: true,
      text: actorName + ' removed ' + (targetEmp ? targetEmp.name : 'a member') + ' from #' + ch.name,
      reactions: [],
      isPinned: false,
      source: 'solari',
      at: nowMs()
    });
    notifyListeners();
    broadcastCrossWindowSync('chat-members-updated', { slug: ch.slug });
    return { ok: true, channel: ch };
  }

  function syncEmployeesFromSlack(slackUsers, options) {
    var opts = options || {};
    var list = Array.isArray(slackUsers) ? slackUsers : [];
    var s = getState();
    s.employees = s.employees || [];
    s.auditTrail = s.auditTrail || [];
    var active = getActiveEmployee();

    var created = [];
    var updated = [];
    var skipped = 0;

    list.forEach(function (su) {
      if (!su || !su.id || su.isBot) {
        skipped++;
        return;
      }
      var cleanEmail = String(su.email || '').trim().toLowerCase();
      var fullName = String(su.realName || su.displayName || su.name || '').trim();
      if (!fullName && cleanEmail) fullName = cleanEmail.split('@')[0];
      if (!fullName) {
        skipped++;
        return;
      }

      var existing = s.employees.find(function (e) {
        if (!e) return false;
        if (su.id && e.slackUserId && e.slackUserId === su.id) return true;
        if (cleanEmail && String(e.email || '').trim().toLowerCase() === cleanEmail) return true;
        if (String(e.name || '').trim().toLowerCase() === fullName.toLowerCase()) return true;
        return false;
      });

      if (existing) {
        var didChange = false;
        if (existing.slackUserId !== su.id) { existing.slackUserId = su.id; didChange = true; }
        if (su.name && existing.slackHandle !== su.name) { existing.slackHandle = su.name; didChange = true; }
        if (cleanEmail && (!existing.email || existing.email.indexOf('@solari.work') !== -1)) {
          existing.email = cleanEmail;
          didChange = true;
        }
        if (su.title && (!existing.role || existing.role === 'Support Agent')) {
          existing.role = String(su.title).trim().slice(0, 80);
          didChange = true;
        }
        if (su.tz && !existing.timezone) {
          existing.timezone = su.tz;
          didChange = true;
        }
        if (didChange) updated.push(existing);
        else skipped++;
        return;
      }

      var parts = fullName.split(/\s+/);
      var firstName = String(su.firstName || parts[0] || fullName).trim();
      var lastName = String(su.lastName || parts.slice(1).join(' ') || '-').trim();
      var fallbackEmail = cleanEmail || (String(su.name || firstName).toLowerCase().replace(/[^a-z0-9._-]/g, '') + '@slack.imported');
      var assignedRole = su.isAdmin ? 'Admin' : (opts.defaultRole || 'Agent');
      var newEmp = addEmployee({
        firstName: firstName,
        lastName: lastName,
        name: fullName,
        email: fallbackEmail,
        role: String(su.title || (su.isAdmin ? 'Workspace Admin' : 'Team Member')).trim().slice(0, 80),
        department: String(su.department || opts.defaultDepartment || 'Delivery').trim(),
        location: opts.defaultLocation || 'Iloilo, Philippines',
        country: 'Philippines',
        assignedClient: opts.defaultClient || 'iPermit',
        timezone: su.tz || s.selectedTimezone || 'Asia/Manila',
        roles: [assignedRole],
        status: 'Active',
        monthlyCompensation: Number(opts.defaultMonthlyPhp) || 32000,
        selectAfterAdd: false
      });
      if (newEmp) {
        newEmp.slackUserId = su.id;
        newEmp.slackHandle = su.name || '';
        newEmp.slackSyncedAt = nowMs();
        created.push(newEmp);
      }
    });

    // Ensure synced employees are included in #general if #general tracks explicit memberIds
    var genCh = (s.chatChannels || []).find(function (c) { return c && c.slug === 'general'; });
    if (genCh && Array.isArray(genCh.memberIds) && genCh.memberIds.length > 0) {
      created.concat(updated).forEach(function (e) {
        if (e && e.id && genCh.memberIds.indexOf(e.id) === -1) genCh.memberIds.push(e.id);
      });
    }

    var summary = {
      ok: true,
      workspaceName: String(opts.workspaceName || 'Slack Workspace'),
      createdCount: created.length,
      updatedCount: updated.length,
      skippedCount: skipped,
      totalProcessed: list.length,
      createdEmployees: created,
      updatedEmployees: updated,
      syncedAt: nowMs()
    };

    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: active ? active.id : '',
      action: 'Slack Employee Sync',
      detail: summary.workspaceName + ': ' + created.length + ' created, ' + updated.length + ' linked/updated (' + skipped + ' unchanged)',
      actor: (active && active.name) || 'Admin',
      at: nowMs()
    });

    emitAction('slackEmpSync', '+' + created.length + ' new, ' + updated.length + ' linked');
    notifyListeners();
    broadcastCrossWindowSync('slack-employees-synced', { createdCount: created.length, updatedCount: updated.length });
    return summary;
  }

  function extractChatMentions(text, employees, senderId) {
    var raw = String(text || '');
    if (raw.indexOf('@') === -1) return [];
    var lower = raw.toLowerCase();
    var allEmps = Array.isArray(employees) ? employees : [];
    var hitMap = {};
    var isBroadcast = /(^|\s)@(channel|here|everyone|all)(?=[\s.,!?:;)\]}'"]|$)/i.test(raw);
    allEmps.forEach(function (e) {
      if (!e || !e.id) return;
      if (isBroadcast) {
        if (e.id !== senderId) hitMap[e.id] = true;
        return;
      }
      var full = String(e.name || '').trim().toLowerCase();
      var first = String(e.firstName || (full.split(/\s+/)[0] || '')).trim().toLowerCase();
      var last = String(e.lastName || '').trim().toLowerCase();
      var fullFirstLast = (first && last && last !== '-') ? (first + ' ' + last) : '';
      var emailPrefix = String(e.email || '').split('@')[0].trim().toLowerCase();
      var slackHandle = String(e.slackHandle || '').trim().toLowerCase().replace(/^@+/, '');
      var candidates = [full, fullFirstLast, first, emailPrefix, slackHandle];
      if (last && last !== '-' && last.length >= 3) candidates.push(last);
      if (first && last && last !== '-') candidates.push(first + '.' + last);

      for (var i = 0; i < candidates.length; i++) {
        var c = candidates[i];
        if (!c || c.length < 2) continue;
        var needle = '@' + c;
        var searchFrom = 0;
        var matched = false;
        var idx;
        while ((idx = lower.indexOf(needle, searchFrom)) !== -1) {
          var beforeOk = idx === 0 || /[\s(,[{]/.test(lower[idx - 1]);
          var afterChar = lower[idx + needle.length] || '';
          var afterOk = !afterChar || /[\s.,!?:;)\]}'"]/.test(afterChar);
          if (beforeOk && afterOk) {
            hitMap[e.id] = true;
            matched = true;
            break;
          }
          searchFrom = idx + 1;
        }
        if (matched) break;
      }
    });
    return Object.keys(hitMap);
  }

  function markChatChannelRead(channelKey, empId) {
    var s = getState();
    var targetId = empId || (getActiveEmployee() && getActiveEmployee().id);
    if (!targetId || !channelKey) return;
    s.chatLastRead = s.chatLastRead || {};
    s.chatLastRead[targetId] = s.chatLastRead[targetId] || {};
    var changed = false;
    var now = nowMs();
    if (!s.chatLastRead[targetId][channelKey] || s.chatLastRead[targetId][channelKey] < now - 500) {
      s.chatLastRead[targetId][channelKey] = now;
      changed = true;
    }
    (s.notifications || []).forEach(function (n) {
      if (n && !n.read && n.employeeId === targetId && n.chatChannel === channelKey && (n.channel === 'Team Chat Mention' || n.channel === 'Team Chat DM')) {
        n.read = true;
        changed = true;
      }
    });
    if (changed) {
      save();
      broadcastCrossWindowSync('chat-read');
      if (isCloudSyncEnabled() && Solari.ChatRealtime && Solari.ChatRealtime.markReadRemote) {
        Solari.ChatRealtime.markReadRemote(channelKey, now);
      }
    }
  }

  function dismissChatMentionBanner(notifId) {
    var s = getState();
    var n = (s.notifications || []).find(function (x) { return x && x.id === notifId; });
    if (!n) return false;
    n.read = true;
    n.bannerDismissed = true;
    notifyListeners();
    broadcastCrossWindowSync('chat-dismiss');
    return true;
  }

  function getChatUnreadSummary(empId) {
    var s = getState();
    var active = getActiveEmployee();
    var targetId = empId || (active && active.id) || '';
    var readMap = (s.chatLastRead && s.chatLastRead[targetId]) || {};
    var byChannel = {};
    var totalUnread = 0;
    var totalMentions = 0;

    var channelBySlug = {};
    (s.chatChannels || []).forEach(function (c) {
      if (c && c.slug) channelBySlug[c.slug] = c;
    });
    (s.chatMessages || []).forEach(function (m) {
      if (!m || !m.channel) return;
      if (m.fromId === targetId) return;
      // Only count DMs involving this employee, or accessible non-DM channels
      if (String(m.channel).indexOf('dm:') === 0) {
        if (String(m.channel).indexOf(targetId) === -1 && m.toId !== targetId) return;
      } else {
        var chObj = channelBySlug[m.channel];
        if (chObj && !canUserAccessChannel(chObj, targetId)) return;
      }
      var lastRead = Number(readMap[m.channel] || 0);
      if ((m.at || 0) <= lastRead) return;
      byChannel[m.channel] = byChannel[m.channel] || { unread: 0, mentions: 0 };
      byChannel[m.channel].unread += 1;
      totalUnread += 1;
      var mentioned = Array.isArray(m.mentionedIds) && m.mentionedIds.indexOf(targetId) !== -1;
      if (mentioned || m.toId === targetId) {
        byChannel[m.channel].mentions += 1;
        totalMentions += 1;
      }
    });

    var activeMentionAlerts = (s.notifications || []).filter(function (n) {
      if (!n || n.read || n.bannerDismissed || n.employeeId !== targetId) return false;
      if (!(n.channel === 'Team Chat Mention' || (n.channel === 'Team Chat DM' && n.isMention))) return false;
      if (n.chatChannel && String(n.chatChannel).indexOf('dm:') !== 0 && channelBySlug[n.chatChannel]) {
        return canUserAccessChannel(channelBySlug[n.chatChannel], targetId);
      }
      return true;
    });

    var chatNotifications = (s.notifications || []).filter(function (n) {
      if (!n || n.employeeId !== targetId) return false;
      if (!(n.channel === 'Team Chat Mention' || n.channel === 'Team Chat DM')) return false;
      if (n.chatChannel && String(n.chatChannel).indexOf('dm:') !== 0 && channelBySlug[n.chatChannel]) {
        return canUserAccessChannel(channelBySlug[n.chatChannel], targetId);
      }
      return true;
    }).slice(0, 15);

    var unreadChatNotifCount = chatNotifications.filter(function (n) { return !n.read; }).length;
    if (unreadChatNotifCount > totalMentions) totalMentions = unreadChatNotifCount;

    return {
      totalUnread: Math.max(totalUnread, unreadChatNotifCount),
      totalMentions: totalMentions,
      byChannel: byChannel,
      activeMentionAlerts: activeMentionAlerts,
      chatNotifications: chatNotifications
    };
  }

  function sendChatMessage(payload) {
    var s = getState();
    s.chatMessages = s.chatMessages || [];
    s.notifications = s.notifications || [];
    var active = getActiveEmployee();
    var sender = active;
    if (payload && payload.fromEmployeeId) {
      var customSender = (s.employees || []).find(function (e) { return e.id === payload.fromEmployeeId; });
      if (customSender) sender = customSender;
    }
    var fromId = (payload && payload.simulateFromId) || (sender && sender.id) || 'emp-admin';
    var fromName = (payload && payload.simulateFromName) || (sender && sender.name) || 'Team Member';
    var fromInitials = (payload && payload.simulateFromInitials) || (sender && sender.initials) ||
      String(fromName).split(/\s+/).map(function (p) { return p[0] || ''; }).join('').slice(0, 2).toUpperCase() || 'TM';

    var text = String((payload && payload.text) || '').trim();
    if (!text) return null;
    var channel = (payload && payload.channel) || 'general';
    var toId = (payload && payload.toId) || '';
    var channelObj = (s.chatChannels || []).find(function (c) { return c && c.slug === channel; }) || null;
    if (channelObj && String(channel).indexOf('dm:') !== 0 && !(payload && payload.simulateFromId)) {
      if (!canUserAccessChannel(channelObj, fromId)) return null;
    }
    var ts = nowMs();
    var mentionedIds = extractChatMentions(text, s.employees || [], fromId).filter(function (tid) {
      return !channelObj || String(channel).indexOf('dm:') === 0 || canUserAccessChannel(channelObj, tid);
    });

    var msg = {
      id: uid('msg'),
      channel: channel,
      fromId: fromId,
      fromName: fromName,
      fromInitials: fromInitials,
      toId: toId,
      parentId: (payload && payload.parentId) || '',
      mentionedIds: mentionedIds,
      text: text,
      reactions: [],
      isPinned: false,
      source: 'solari',
      at: ts
    };
    s.chatMessages.push(msg);
    if (s.chatMessages.length > 2500) {
      s.chatMessages = s.chatMessages.slice(-2500);
    }

    // Mark sender's own channel read timestamp
    s.chatLastRead = s.chatLastRead || {};
    s.chatLastRead[fromId] = s.chatLastRead[fromId] || {};
    s.chatLastRead[fromId][channel] = ts;

    var chLabel = String(channel).indexOf('dm:') === 0 ? 'Direct Message' : ('#' + channel);
    var notifiedIds = {};

    mentionedIds.forEach(function (targetId) {
      if (!targetId || targetId === fromId) return;
      notifiedIds[targetId] = true;
      var notif = {
        id: uid('notif-chat'),
        employeeId: targetId,
        channel: 'Team Chat Mention',
        isMention: true,
        chatChannel: channel,
        messageId: msg.id,
        fromId: fromId,
        fromName: fromName,
        title: fromName + ' mentioned you in ' + chLabel,
        message: text.slice(0, 180),
        at: ts,
        read: false
      };
      s.notifications.unshift(notif);
      if (active && targetId === active.id && Solari.UI) {
        if (typeof Solari.UI.showMentionFloat === 'function') {
          Solari.UI.showMentionFloat(notif);
        }
        if (typeof Solari.UI.notifyDesktop === 'function') {
          Solari.UI.notifyDesktop(notif.title, notif.message, {
            channel: channel,
            messageId: msg.id,
            tag: notif.id
          });
        }
      }
    });

    if (toId && toId !== fromId && !notifiedIds[toId]) {
      var dmNotif = {
        id: uid('notif-dm'),
        employeeId: toId,
        channel: 'Team Chat DM',
        isMention: false,
        chatChannel: channel,
        messageId: msg.id,
        fromId: fromId,
        fromName: fromName,
        title: 'Direct Message from ' + fromName,
        message: text.slice(0, 180),
        at: ts,
        read: false
      };
      s.notifications.unshift(dmNotif);
      if (active && toId === active.id && Solari.UI) {
        if (typeof Solari.UI.showMentionFloat === 'function') {
          Solari.UI.showMentionFloat(dmNotif);
        }
        if (typeof Solari.UI.notifyDesktop === 'function') {
          Solari.UI.notifyDesktop(dmNotif.title, dmNotif.message, {
            channel: channel,
            messageId: msg.id,
            tag: dmNotif.id
          });
        }
      }
    }

    if (s.notifications.length > 150) {
      s.notifications = s.notifications.slice(0, 150);
    }

    emitAction('chat', fromName + ': ' + text.slice(0, 40));
    notifyListeners();
    if (isCloudSyncEnabled()) {
      if (Solari.ChatRealtime && Solari.ChatRealtime.pushMessage) {
        Solari.ChatRealtime.pushMessage(msg);
      }
      if (cloudPushTimer) {
        global.clearTimeout(cloudPushTimer);
        cloudPushTimer = null;
      }
      pushStateToCloud();
    }
    broadcastCrossWindowSync('chat-message', { messageId: msg.id, channel: channel });
    return msg;
  }

  function triggerTestMentionAlert(channelKey) {
    var s = getState();
    var active = getActiveEmployee();
    if (!active) return null;
    var peer = (s.employees || []).find(function (e) { return e && e.id !== active.id; });
    var simId = peer ? peer.id : 'emp-qa-notifier';
    var simName = peer ? peer.name : 'QA Coordinator';
    var simInit = peer ? peer.initials : 'QA';
    var ch = channelKey || 'general';
    return sendChatMessage({
      channel: ch,
      simulateFromId: simId,
      simulateFromName: simName,
      simulateFromInitials: simInit,
      text: '@' + active.name + ' Quick check-in: can you review the latest shift handoff in #' + ch + '?'
    });
  }

  function toggleChatReaction(messageId, emoji) {
    var s = getState();
    var msg = (s.chatMessages || []).find(function (m) { return m && m.id === messageId; });
    var cleanEmoji = String(emoji || '').trim().slice(0, 12);
    if (!msg || !cleanEmoji) return null;
    var active = getActiveEmployee();
    var uidVal = active ? active.id : 'anon';
    msg.reactions = Array.isArray(msg.reactions) ? msg.reactions : [];
    var entry = msg.reactions.find(function (r) { return r && r.emoji === cleanEmoji; });
    if (!entry) {
      msg.reactions.push({ emoji: cleanEmoji, count: 1, userIds: [uidVal] });
    } else {
      entry.userIds = Array.isArray(entry.userIds) ? entry.userIds : [];
      var idx = entry.userIds.indexOf(uidVal);
      if (idx === -1) {
        entry.userIds.push(uidVal);
        entry.count = Math.max(entry.userIds.length, (entry.count || 0) + 1);
      } else {
        entry.userIds.splice(idx, 1);
        entry.count = Math.max(0, (entry.count || 1) - 1);
        if (entry.count <= 0 && entry.userIds.length === 0) {
          msg.reactions = msg.reactions.filter(function (r) { return r !== entry; });
        }
      }
    }
    msg.editedAt = msg.editedAt || null;
    notifyListeners();
    if (isCloudSyncEnabled() && Solari.ChatRealtime && Solari.ChatRealtime.mutateMessage) {
      Solari.ChatRealtime.mutateMessage(msg.id, { action: 'reaction', emoji: cleanEmoji, reactions: msg.reactions });
    }
    return msg;
  }

  function editChatMessage(messageId, newText) {
    var s = getState();
    var active = getActiveEmployee();
    var msg = (s.chatMessages || []).find(function (m) { return m && m.id === messageId; });
    var cleanText = String(newText || '').trim();
    if (!msg || !cleanText) return null;
    if (active && msg.fromId !== active.id && !(typeof isManagerOrUp === 'function' && isManagerOrUp())) {
      return null;
    }
    msg.text = cleanText;
    msg.editedAt = nowMs();
    emitAction('chatEdit', 'Edited message in #' + msg.channel);
    notifyListeners();
    if (isCloudSyncEnabled() && Solari.ChatRealtime && Solari.ChatRealtime.mutateMessage) {
      Solari.ChatRealtime.mutateMessage(msg.id, { action: 'edit', text: cleanText, editedAt: msg.editedAt });
    }
    return msg;
  }

  function toggleChatPin(messageId) {
    var s = getState();
    var msg = (s.chatMessages || []).find(function (m) { return m && m.id === messageId; });
    if (!msg) return null;
    msg.isPinned = !msg.isPinned;
    emitAction('chatPin', (msg.isPinned ? 'Pinned' : 'Unpinned') + ' message in #' + msg.channel);
    notifyListeners();
    if (isCloudSyncEnabled() && Solari.ChatRealtime && Solari.ChatRealtime.mutateMessage) {
      Solari.ChatRealtime.mutateMessage(msg.id, { action: 'pin', isPinned: msg.isPinned });
    }
    return msg;
  }

  function deleteChatMessage(messageId) {
    var s = getState();
    var active = getActiveEmployee();
    var msg = (s.chatMessages || []).find(function (m) { return m && m.id === messageId; });
    if (!msg) return false;
    var canDelete = (active && msg.fromId === active.id) || (typeof isManagerOrUp === 'function' && isManagerOrUp());
    if (!canDelete) return false;
    s.chatMessages = (s.chatMessages || []).filter(function (m) {
      return m && m.id !== messageId && m.parentId !== messageId;
    });
    notifyListeners();
    if (isCloudSyncEnabled() && Solari.ChatRealtime && Solari.ChatRealtime.deleteMessageRemote) {
      Solari.ChatRealtime.deleteMessageRemote(messageId);
    }
    return true;
  }

  function applyRealtimeChatMessage(msg) {
    if (!msg || !msg.id) return false;
    var s = getState();
    s.chatMessages = s.chatMessages || [];
    var existingIdx = s.chatMessages.findIndex(function (m) { return m && m.id === msg.id; });
    if (existingIdx !== -1) {
      s.chatMessages[existingIdx] = Object.assign({}, s.chatMessages[existingIdx], msg);
    } else {
      s.chatMessages.push(msg);
      s.chatMessages.sort(function (a, b) { return (Number(a.at) || 0) - (Number(b.at) || 0); });
    }
    save();
    seenNotificationIds = seenNotificationIds || {};
    var active = getActiveEmployee();
    if (active && msg.fromId !== active.id) {
      var isMentioned = Array.isArray(msg.mentionedIds) && msg.mentionedIds.indexOf(active.id) !== -1;
      var isDmToMe = msg.toId && msg.toId === active.id;
      if (isMentioned || isDmToMe) {
        var notifKey = 'rt-' + msg.id;
        if (!seenNotificationIds[notifKey]) {
          seenNotificationIds[notifKey] = true;
          var chLabel = String(msg.channel || '').indexOf('dm:') === 0 ? 'Direct Message' : ('#' + msg.channel);
          var notif = {
            id: 'notif-rt-' + msg.id,
            employeeId: active.id,
            channel: isMentioned ? 'Team Chat Mention' : 'Team Chat DM',
            isMention: isMentioned,
            chatChannel: msg.channel,
            messageId: msg.id,
            fromId: msg.fromId,
            fromName: msg.fromName,
            title: isMentioned ? (msg.fromName + ' mentioned you in ' + chLabel) : ('Direct Message from ' + msg.fromName),
            message: String(msg.text || '').slice(0, 180),
            at: Number(msg.at) || nowMs(),
            read: false
          };
          s.notifications = s.notifications || [];
          if (!s.notifications.some(function (n) { return n && n.messageId === msg.id && n.employeeId === active.id; })) {
            s.notifications.unshift(notif);
          }
          if (Solari.UI && typeof Solari.UI.showMentionFloat === 'function') {
            Solari.UI.showMentionFloat(notif);
          }
        }
      }
    }
    notifyListeners();
    return true;
  }

  function applyRealtimeChatUpdate(msg) {
    if (!msg || !msg.id) return false;
    var s = getState();
    s.chatMessages = s.chatMessages || [];
    var idx = s.chatMessages.findIndex(function (m) { return m && m.id === msg.id; });
    if (idx === -1) return false;
    s.chatMessages[idx] = Object.assign({}, s.chatMessages[idx], msg);
    save();
    notifyListeners();
    return true;
  }

  function applyRealtimeChatDelete(messageId) {
    if (!messageId) return false;
    var s = getState();
    var before = (s.chatMessages || []).length;
    s.chatMessages = (s.chatMessages || []).filter(function (m) {
      return m && m.id !== messageId && m.parentId !== messageId;
    });
    if (s.chatMessages.length !== before) {
      save();
      notifyListeners();
      return true;
    }
    return false;
  }

  function applyRealtimeMention(notif) {
    if (!notif || !notif.id) return false;
    var s = getState();
    s.notifications = s.notifications || [];
    if (!s.notifications.some(function (n) { return n && n.id === notif.id; })) {
      s.notifications.unshift(notif);
      save();
      if (Solari.UI && typeof Solari.UI.showMentionFloat === 'function') {
        Solari.UI.showMentionFloat(notif);
      }
      notifyListeners();
    }
    return true;
  }

  function prependChatHistory(olderMessages) {
    if (!Array.isArray(olderMessages) || !olderMessages.length) return 0;
    var s = getState();
    s.chatMessages = s.chatMessages || [];
    var existingIds = {};
    s.chatMessages.forEach(function (m) { if (m && m.id) existingIds[m.id] = true; });
    var added = 0;
    olderMessages.forEach(function (m) {
      if (m && m.id && !existingIds[m.id]) {
        existingIds[m.id] = true;
        s.chatMessages.push(m);
        added++;
      }
    });
    if (added > 0) {
      s.chatMessages.sort(function (a, b) { return (Number(a.at) || 0) - (Number(b.at) || 0); });
      save();
      notifyListeners();
    }
    return added;
  }

  function importSlackData(payload) {
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: 'Invalid Slack import payload.' };
    }
    var s = getState();
    s.chatChannels = Array.isArray(s.chatChannels) ? s.chatChannels : [];
    s.chatMessages = Array.isArray(s.chatMessages) ? s.chatMessages : [];
    s.slackImportHistory = Array.isArray(s.slackImportHistory) ? s.slackImportHistory : [];
    s.auditTrail = Array.isArray(s.auditTrail) ? s.auditTrail : [];

    var active = getActiveEmployee();
    var slackUsers = Array.isArray(payload.users) ? payload.users : [];
    var empSyncSummary = null;
    if (payload.syncEmployees && slackUsers.length) {
      var usersToSync = Array.isArray(payload.syncUserIds) && payload.syncUserIds.length
        ? slackUsers.filter(function (u) { return u && payload.syncUserIds.indexOf(u.id) !== -1; })
        : slackUsers;
      empSyncSummary = syncEmployeesFromSlack(usersToSync, {
        workspaceName: payload.workspaceName,
        defaultDepartment: payload.defaultDepartment,
        defaultClient: payload.defaultClient,
        defaultRole: payload.defaultRole
      });
    }

    var employees = s.employees || [];
    var slackUserMap = {};
    var matchedUserIds = {};

    slackUsers.forEach(function (su) {
      if (!su || !su.id) return;
      var email = String(su.email || '').trim().toLowerCase();
      var displayName = String(su.realName || su.displayName || su.name || 'Slack User').trim();
      var matchedEmp = employees.find(function (e) {
        if (su.id && e.slackUserId && e.slackUserId === su.id) return true;
        if (email && String(e.email || '').trim().toLowerCase() === email) return true;
        if (displayName && String(e.name || '').trim().toLowerCase() === displayName.toLowerCase()) return true;
        return false;
      });
      if (matchedEmp) matchedUserIds[matchedEmp.id] = true;
      var initials = matchedEmp
        ? matchedEmp.initials
        : displayName.split(/\s+/).map(function (p) { return p[0] || ''; }).join('').slice(0, 2).toUpperCase() || 'SL';
      slackUserMap[su.id] = {
        solariId: matchedEmp ? matchedEmp.id : ('slack-' + su.id),
        name: matchedEmp ? matchedEmp.name : displayName,
        initials: initials,
        matched: Boolean(matchedEmp),
        slackId: su.id,
        email: email
      };
    });

    var channelsAdded = 0;
    var channelsUpdated = 0;
    var channelSlugBySlackId = {};

    (payload.channels || []).forEach(function (sc) {
      if (!sc) return;
      if (sc.isDm) {
        var peerSlackId = sc.dmPeerSlackId || '';
        var peerInfo = slackUserMap[peerSlackId];
        var myId = active ? active.id : 'emp-admin';
        if (peerInfo && peerInfo.matched && peerInfo.solariId !== myId) {
          var dmSlug = 'dm:' + [myId, peerInfo.solariId].sort().join('::');
          channelSlugBySlackId[sc.id] = { slug: dmSlug, toId: peerInfo.solariId };
          return;
        }
        var dmFallbackSlug = slugifyChannelName('slack-dm-' + (sc.name || peerInfo && peerInfo.name || sc.id));
        channelSlugBySlackId[sc.id] = { slug: dmFallbackSlug, toId: '' };
        var existingDmCh = s.chatChannels.find(function (c) { return c && (c.slackChannelId === sc.id || c.slug === dmFallbackSlug); });
        if (!existingDmCh) {
          s.chatChannels.push({
            id: uid('ch-sl'),
            slug: dmFallbackSlug,
            name: 'dm-' + ((peerInfo && peerInfo.name) || sc.name || sc.id),
            description: 'Imported Slack direct message history',
            topic: 'Slack DM',
            isPrivate: true,
            slackChannelId: sc.id,
            source: 'slack',
            createdAt: nowMs()
          });
          channelsAdded++;
        } else {
          channelsUpdated++;
        }
        return;
      }

      var slug = slugifyChannelName(sc.name || sc.slug || sc.id);
      if (!slug) return;
      channelSlugBySlackId[sc.id] = { slug: slug, toId: '' };
      var existing = s.chatChannels.find(function (c) {
        return c && ((sc.id && c.slackChannelId === sc.id) || c.slug === slug);
      });
      var mappedMemberIds = [];
      if (active && active.id) mappedMemberIds.push(active.id);
      if (Array.isArray(sc.memberSlackIds)) {
        sc.memberSlackIds.forEach(function (suid) {
          var info = slackUserMap[suid];
          if (info && info.matched && info.solariId && mappedMemberIds.indexOf(info.solariId) === -1) {
            mappedMemberIds.push(info.solariId);
          }
        });
      }

      if (existing) {
        if (sc.topic) existing.topic = String(sc.topic).slice(0, 180);
        if (sc.purpose || sc.description) existing.description = String(sc.purpose || sc.description).slice(0, 260);
        if (sc.id && !existing.slackChannelId) existing.slackChannelId = sc.id;
        if (mappedMemberIds.length) {
          existing.memberIds = Array.isArray(existing.memberIds) ? existing.memberIds : [];
          mappedMemberIds.forEach(function (mid) {
            if (existing.memberIds.indexOf(mid) === -1) existing.memberIds.push(mid);
          });
        }
        channelsUpdated++;
      } else {
        s.chatChannels.push({
          id: uid('ch-sl'),
          slug: slug,
          name: String(sc.name || slug).trim(),
          description: String(sc.purpose || sc.description || '').trim().slice(0, 260),
          topic: String(sc.topic || '').trim().slice(0, 180),
          isPrivate: Boolean(sc.isPrivate),
          memberIds: mappedMemberIds,
          slackChannelId: sc.id || '',
          source: 'slack',
          createdBy: active ? active.id : '',
          createdAt: nowMs()
        });
        channelsAdded++;
      }
    });

    // Build deduplication & thread lookup indexes
    var existingBySlackKey = {};
    var parentIdBySlackKey = {};
    s.chatMessages.forEach(function (m) {
      if (m && m.slackChannelId && m.slackTs) {
        var key = m.slackChannelId + ':' + m.slackTs;
        existingBySlackKey[key] = m;
        parentIdBySlackKey[key] = m.id;
      }
    });

    var incomingMessages = (payload.messages || []).slice().sort(function (a, b) {
      return (Number(a.at) || 0) - (Number(b.at) || 0);
    });

    var messagesImported = 0;
    var messagesSkipped = 0;
    var threadsLinked = 0;
    var reactionsImported = 0;

    // Pass 1: Insert top-level messages first so thread replies can link to parentId
    var topLevel = [];
    var replies = [];
    incomingMessages.forEach(function (im) {
      if (!im || !String(im.text || '').trim()) return;
      if (im.threadTs && im.slackTs && im.threadTs !== im.slackTs) {
        replies.push(im);
      } else {
        topLevel.push(im);
      }
    });

    function ingestOne(im, isReply) {
      var chInfo = channelSlugBySlackId[im.slackChannelId] || { slug: slugifyChannelName(im.channel || 'general') || 'general', toId: '' };
      var dedupeKey = (im.slackChannelId && im.slackTs) ? (im.slackChannelId + ':' + im.slackTs) : '';
      if (dedupeKey && existingBySlackKey[dedupeKey]) {
        // Update reactions/pin if newer data has them
        var existMsg = existingBySlackKey[dedupeKey];
        if (Array.isArray(im.reactions) && im.reactions.length && (!existMsg.reactions || !existMsg.reactions.length)) {
          existMsg.reactions = im.reactions;
        }
        if (im.isPinned && !existMsg.isPinned) existMsg.isPinned = true;
        messagesSkipped++;
        return;
      }

      var mappedAuthor = im.slackUserId ? slackUserMap[im.slackUserId] : null;
      var authorName = (mappedAuthor && mappedAuthor.name) || im.fromName || 'Slack User';
      var authorId = (mappedAuthor && mappedAuthor.solariId) || im.fromId || ('slack-' + (im.slackUserId || 'user'));
      var authorInitials = (mappedAuthor && mappedAuthor.initials) ||
        authorName.split(/\s+/).map(function (p) { return p[0] || ''; }).join('').slice(0, 2).toUpperCase() || 'SL';

      var parentId = '';
      if (isReply && im.slackChannelId && im.threadTs) {
        var pKey = im.slackChannelId + ':' + im.threadTs;
        if (parentIdBySlackKey[pKey]) {
          parentId = parentIdBySlackKey[pKey];
          threadsLinked++;
        }
      }

      var reactions = Array.isArray(im.reactions)
        ? im.reactions.map(function (r) {
            var uIds = (r.userIds || []).map(function (uidRaw) {
              return (slackUserMap[uidRaw] && slackUserMap[uidRaw].solariId) || ('slack-' + uidRaw);
            });
            reactionsImported += Number(r.count || uIds.length || 1);
            return {
              emoji: String(r.emoji || '👍'),
              count: Number(r.count || uIds.length || 1),
              userIds: uIds
            };
          })
        : [];

      var newId = uid('slk');
      var msgObj = {
        id: newId,
        channel: chInfo.slug,
        fromId: authorId,
        fromName: authorName,
        fromInitials: authorInitials,
        toId: chInfo.toId || '',
        parentId: parentId,
        text: String(im.text || '').trim(),
        reactions: reactions,
        isPinned: Boolean(im.isPinned),
        slackTs: im.slackTs || '',
        slackChannelId: im.slackChannelId || '',
        slackThreadTs: im.threadTs || '',
        source: 'slack',
        at: Number(im.at) || nowMs()
      };
      s.chatMessages.push(msgObj);
      if (dedupeKey) {
        existingBySlackKey[dedupeKey] = msgObj;
        parentIdBySlackKey[dedupeKey] = newId;
      }
      messagesImported++;
    }

    topLevel.forEach(function (m) { ingestOne(m, false); });
    replies.forEach(function (m) { ingestOne(m, true); });

    // Sort chronologically & keep up to 2500 messages
    s.chatMessages.sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    if (s.chatMessages.length > 2500) {
      s.chatMessages = s.chatMessages.slice(-2500);
    }

    var summary = {
      ok: true,
      workspaceName: String(payload.workspaceName || 'Slack Workspace'),
      workspaceId: String(payload.workspaceId || ''),
      channelsAdded: channelsAdded,
      channelsUpdated: channelsUpdated,
      messagesImported: messagesImported,
      messagesSkipped: messagesSkipped,
      threadsLinked: threadsLinked,
      reactionsImported: reactionsImported,
      usersMatched: Object.keys(matchedUserIds).length,
      employeesCreated: empSyncSummary ? empSyncSummary.createdCount : 0,
      employeesUpdated: empSyncSummary ? empSyncSummary.updatedCount : 0,
      importedBy: active ? active.name : 'Admin',
      importedAt: nowMs()
    };

    s.slackImportHistory.unshift(summary);
    if (s.slackImportHistory.length > 20) s.slackImportHistory = s.slackImportHistory.slice(0, 20);

    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: active ? active.id : '',
      action: 'Slack API Import',
      detail: summary.workspaceName + ': ' + messagesImported + ' messages imported (' + messagesSkipped + ' duplicates skipped), ' + channelsAdded + ' new channels',
      actor: active ? active.name : 'Admin',
      at: nowMs()
    });

    emitAction('slackImport', summary.workspaceName + ' (+' + messagesImported + ' msgs)');
    notifyListeners();
    return summary;
  }

  function callBackendApi(path, method, payload) {
    var base = getApiBaseUrl();
    var targetUrl = (base ? base : '') + path;
    var headers = { 'Content-Type': 'application/json' };
    var tokenPromise = (typeof cloudTokenProvider === 'function' && global.SOLARI_REQUIRE_AUTH !== false)
      ? Promise.resolve().then(function () { return cloudTokenProvider(); }).catch(function () { return null; })
      : Promise.resolve(null);

    return tokenPromise.then(function (jwt) {
      if (jwt) headers.Authorization = 'Bearer ' + jwt;
      return fetch(targetUrl, {
        method: method || 'POST',
        headers: headers,
        body: payload !== undefined ? JSON.stringify(payload) : undefined
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) {
            var errMsg = (data && (data.error || data.message)) || ('Request failed (HTTP ' + res.status + ')');
            throw new Error(errMsg);
          }
          return data;
        });
      });
    });
  }

  function signWorkorderClient(woId, signerName) {
    var s = getState();
    var wo = (s.workorders || []).find(function (w) { return w.id === woId; });
    if (!wo) return;
    wo.executionClientSigned = (signerName || wo.executionClientRep || 'Client Representative') + ' (Signed)';
    wo.executionClientDate = Solari.Time.getDateKeyInZone(nowMs(), s.selectedTimezone);
    wo.status = 'Executed';
    emitAction('signWorkorder', 'WO #' + wo.woNumber);
    notifyListeners();
  }

  function syncAuthenticatedUser(profile) {
    if (!profile) return null;
    var s = getState();
    var cleanEmail = String(profile.email || '').trim().toLowerCase();
    var validRoles = (Solari.Data.ACCESS_ROLES || []).map(function (r) { return r.id; });
    var metaRole = validRoles.indexOf(profile.role) !== -1 ? profile.role : '';

    var matched = s.employees.find(function (e) {
      if (profile.clerkUserId && e.clerkUserId === profile.clerkUserId) return true;
      if (cleanEmail && String(e.email || '').trim().toLowerCase() === cleanEmail) return true;
      return false;
    });

    if (!matched && s.employees.length === 1 && (s.employees[0].id === 'emp-admin' || s.employees[0].id === 'emp-admin-1') && !s.employees[0].clerkUserId) {
      matched = s.employees[0];
      matched.firstName = profile.firstName || matched.firstName;
      matched.lastName = profile.lastName || matched.lastName;
      matched.name = profile.name || matched.name;
      matched.initials = (matched.name || 'CE').split(/\s+/).map(function (p) { return p[0]; }).join('').slice(0, 2).toUpperCase();
      if (cleanEmail) matched.email = cleanEmail;
      var isDarylCeo = cleanEmail === 'daryl@solaristaffing.com';
      if (metaRole) {
        matched.roles = isDarylCeo ? ['CEO', 'Admin'] : [metaRole === 'CEO' ? 'Executive' : metaRole];
      } else {
        matched.roles = isDarylCeo ? ['CEO', 'Admin'] : ['Executive', 'Admin'];
      }
      matched.role = (matched.roles.indexOf('CEO') !== -1 && isDarylCeo) ? 'CEO' : 'Executive';
    }

    if (matched) {
      if (profile.clerkUserId) matched.clerkUserId = profile.clerkUserId;
      if (metaRole) {
        if (!Array.isArray(matched.roles) || !matched.roles.length || (matched.roles.length === 1 && matched.roles[0] === 'Agent' && metaRole !== 'Agent')) {
          matched.roles = [metaRole];
          if (metaRole === 'Admin' && (!matched.role || matched.role === 'Support Agent')) {
            matched.role = 'System Administrator';
          }
        }
      }
      s.activeEmployeeId = matched.id;
      authenticatedEmployeeId = matched.id;
      s.rolePreview = null;
      emitAction('authSync', matched.name);
      notifyListeners();
      return matched;
    }

    var created = addEmployee({
      firstName: profile.firstName,
      lastName: profile.lastName,
      name: profile.name,
      email: cleanEmail,
      employeeId: profile.employeeId || '',
      department: profile.department || 'Delivery',
      location: profile.location || 'Iloilo',
      hourlyRate: profile.hourlyRate || 90,
      clerkUserId: profile.clerkUserId,
      status: 'Active',
      roles: [metaRole || 'Agent'],
      role: metaRole ? (metaRole + ' User') : 'Support Agent',
      selectAfterAdd: true
    });
    if (created) {
      created.clerkUserId = profile.clerkUserId;
      authenticatedEmployeeId = created.id;
      s.rolePreview = null;
      notifyListeners();
    }
    return created;
  }

  function getApiBaseUrl() {
    if (typeof global.SOLARI_API_BASE_URL === 'string') {
      return global.SOLARI_API_BASE_URL.replace(/\/+$/, '');
    }
    if (global.SOLARI_ENV === 'qa' && global.location && global.location.hostname === 'qa.solaristaffing.net') {
      return global.location.origin.replace(/\/+$/, '');
    }
    var cfg = global.SOLARI_CLERK_CONFIG || {};
    return (cfg.apiBaseUrl || '').replace(/\/+$/, '');
  }

  function isCloudSyncEnabled() {
    if (global.SOLARI_REQUIRE_AUTH === false) return false;
    return Boolean(typeof cloudTokenProvider === 'function' && (getApiBaseUrl() || typeof global.SOLARI_API_BASE_URL === 'string'));
  }

  function getCloudAuthToken() {
    if (typeof cloudTokenProvider !== 'function') return Promise.resolve('');
    try {
      return Promise.resolve(cloudTokenProvider()).catch(function () { return ''; });
    } catch (e) {
      return Promise.resolve('');
    }
  }

  function isCloudUserSynced() {
    return Boolean(cloudUserSynced);
  }

  function resetCloudSyncSession() {
    cloudUserSynced = false;
    cloudUserSyncInFlight = false;
    cloudTokenProvider = null;
    cloudProfile = null;
    lastServerUpdatedAt = '';
    dirtyFullSync = false;
    if (Solari.ChatRealtime && typeof Solari.ChatRealtime.disconnect === 'function') {
      Solari.ChatRealtime.disconnect();
    }
  }

  function configureCloudSync(options) {
    var opts = options || {};
    if (typeof opts.getToken === 'function') {
      cloudTokenProvider = opts.getToken;
    }
    if (opts.profile) {
      cloudProfile = opts.profile;
    }
    if (opts.deferRealtime) {
      cloudUserSynced = false;
      return;
    }
    if (cloudUserSynced && isCloudSyncEnabled() && Solari.ChatRealtime && Solari.ChatRealtime.connect) {
      Solari.ChatRealtime.connect();
    }
  }

  function buildRemoteSignature(s) {
    if (!s) return '';
    return JSON.stringify({
      employees: s.employees || [],
      shifts: s.shifts || [],
      deletedShiftIds: s.deletedShiftIds || [],
      ptoRequests: s.ptoRequests || [],
      schedules: s.schedules || [],
      deletedScheduleIds: s.deletedScheduleIds || [],
      scheduleSwaps: s.scheduleSwaps || [],
      announcements: s.announcements || [],
      deletedAnnouncementIds: s.deletedAnnouncementIds || [],
      auditTrail: (s.auditTrail || []).slice(0, 60),
      timeclockModifications: s.timeclockModifications || [],
      payrollDisputes: s.payrollDisputes || [],
      requisitions: s.requisitions || [],
      deletedRequisitionIds: s.deletedRequisitionIds || [],
      candidates: s.candidates || [],
      deletedCandidateIds: s.deletedCandidateIds || [],
      contracts: s.contracts || [],
      workspaceLogs: s.workspaceLogs || [],
      deletedWorkspaceLogIds: s.deletedWorkspaceLogIds || [],
      invoicingTracker: s.invoicingTracker || [],
      deletedInvoicingIds: s.deletedInvoicingIds || [],
      eodEmailLogs: (s.eodEmailLogs || []).slice(0, 50),
      chatChannels: s.chatChannels || [],
      chatMessages: s.chatMessages || [],
      slackImportHistory: s.slackImportHistory || [],
      crmDeals: s.crmDeals || [],
      workorders: s.workorders || [],
      notifications: s.notifications || [],
      customHolidays: s.customHolidays || [],
      deletedHolidayIds: s.deletedHolidayIds || [],
      customWorkflows: s.customWorkflows || [],
      customClients: s.customClients || [],
      customSops: s.customSops || [],
      trainingResources: s.trainingResources || [],
      workflowOverrides: s.workflowOverrides || {},
      rolePermissionOverrides: s.rolePermissionOverrides || {},
      monthlyBillableApprovals: s.monthlyBillableApprovals || {},
      excessHourApprovals: s.excessHourApprovals || {},
      advanceInvoices: s.advanceInvoices || {},
      invoiceArchive: s.invoiceArchive || [],
      deletedInvoiceArchiveIds: s.deletedInvoiceArchiveIds || [],
      opexSubscriptions: s.opexSubscriptions || [],
      deletedOpexIds: s.deletedOpexIds || [],
      opexSeeded: Boolean(s.opexSeeded),
      integrations: s.integrations || {},
      deletedWorkflowIds: s.deletedWorkflowIds || []
    });
  }

  function hasFocusedFormControl() {
    if (typeof document === 'undefined' || !document.activeElement) return false;
    var el = document.activeElement;
    var tag = (el.tagName || '').toUpperCase();
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return false;
    // Allow Team Chat compose/search inputs to receive live updates (UI preserves draft + caret)
    if (el.id === 'chat-msg-input' || el.id === 'chat-thread-input') return false;
    return Boolean(
      (el.closest && (el.closest('#main-content') || el.closest('#modal-root')))
    );
  }

  function resolveSyncedEmployeeId(employees, profile, fallbackId) {
    if (!Array.isArray(employees) || !employees.length) return fallbackId;
    var sub = profile && profile.clerkUserId ? String(profile.clerkUserId) : '';
    var mail = profile && profile.email ? String(profile.email).trim().toLowerCase() : '';
    if (sub) {
      var bySub = employees.find(function (e) { return e.clerkUserId === sub; });
      if (bySub) return bySub.id;
    }
    if (mail) {
      var byMail = employees.find(function (e) {
        return String(e.email || '').trim().toLowerCase() === mail;
      });
      if (byMail) return byMail.id;
    }
    if (fallbackId && employees.some(function (e) { return e.id === fallbackId; })) {
      return fallbackId;
    }
    return employees[0].id;
  }

  var apiErrorReportMap = {};
  var reportedOverbreakKeys = {};
  var reportedOverdueShiftKeys = {};
  var lastKnownAuthToken = null;
  var activePushPromise = null;
  var lastClockOutSyncPromise = null;

  function hasPendingShiftSync() {
    return Boolean(Object.keys(dirtyShiftIds || {}).length > 0 || (pendingDeletedShiftIds && pendingDeletedShiftIds.length > 0) || cloudPushInFlight);
  }

  function flushPendingTimeclockSync(maxWaitMs) {
    var timeoutMs = Math.max(500, Number(maxWaitMs) || 5000);
    if (!isCloudSyncEnabled()) return Promise.resolve({ skipped: true });
    var prom = null;
    if (cloudPushInFlight && activePushPromise) {
      prom = activePushPromise;
    } else if (Object.keys(dirtyShiftIds || {}).length > 0 || (pendingDeletedShiftIds && pendingDeletedShiftIds.length > 0)) {
      prom = pushStateToCloud();
    } else {
      return Promise.resolve({ ok: true, clean: true });
    }
    return new Promise(function (resolve) {
      var settled = false;
      var t = global.setTimeout(function () {
        if (!settled) { settled = true; resolve({ ok: false, timedOut: true }); }
      }, timeoutMs);
      Promise.resolve(prom).then(function (r) {
        if (!settled) { settled = true; global.clearTimeout(t); resolve(r || { ok: true }); }
      }).catch(function (e) {
        if (!settled) { settled = true; global.clearTimeout(t); resolve({ ok: false, error: e && e.message }); }
      });
    });
  }

  function flushTimeclockKeepaliveSync() {
    try {
      if (!isCloudSyncEnabled() || typeof fetch !== 'function') return false;
      var dKeys = Object.keys(dirtyShiftIds || {});
      var delCopy = (pendingDeletedShiftIds || []).slice();
      if (!dKeys.length && !delCopy.length) return false;
      var base = getApiBaseUrl();
      if (!base) return false;
      var st = getState();
      var activeEmp = getActiveEmployee();
      var headers = { 'Content-Type': 'application/json' };
      if (lastKnownAuthToken && lastKnownAuthToken !== 'cf-access-cookie') {
        headers['Authorization'] = 'Bearer ' + lastKnownAuthToken;
      }
      var bodyStr = JSON.stringify({
        callerEmail: (cloudProfile && cloudProfile.email) || (activeEmp && activeEmp.email) || '',
        shifts: (st.shifts || []).filter(function (sh) { return sh && sh.id && dirtyShiftIds[sh.id]; }),
        deletedShiftIds: delCopy
      });
      if (bodyStr.length > 60000) return false;
      fetch(base + '/api/timeclock/sync', {
        method: 'POST',
        headers: headers,
        body: bodyStr,
        keepalive: true,
        credentials: 'same-origin'
      }).catch(function () {});
      return true;
    } catch (e) {
      return false;
    }
  }

  function getLastClockOutSyncPromise() {
    return lastClockOutSyncPromise || Promise.resolve({ ok: true, skipped: true });
  }

  function mergeBreaksMonotonic(localBreaks, remoteBreaks, allowManualOverride) {
    if (allowManualOverride === 'local') {
      return (Array.isArray(localBreaks) ? localBreaks : []).filter(function (b) { return b && b.id; }).map(function (b) { return Object.assign({}, b); });
    }
    if (allowManualOverride === 'remote' || allowManualOverride === true) {
      return (Array.isArray(remoteBreaks) ? remoteBreaks : []).filter(function (b) { return b && b.id; }).map(function (b) { return Object.assign({}, b); });
    }
    var map = {};
    var order = [];
    function addList(list) {
      (Array.isArray(list) ? list : []).forEach(function (b) {
        if (!b || !b.id) return;
        var prev = map[b.id];
        if (!prev) {
          map[b.id] = Object.assign({}, b);
          order.push(b.id);
          return;
        }
        var merged = Object.assign({}, prev, b);
        var prevEnd = prev.endMs ? Number(prev.endMs) : 0;
        var nextEnd = b.endMs ? Number(b.endMs) : 0;
        if (prevEnd && !nextEnd) {
          merged.endMs = prev.endMs;
        } else if (nextEnd && !prevEnd) {
          merged.endMs = b.endMs;
        } else if (prevEnd && nextEnd) {
          merged.endMs = Math.min(prevEnd, nextEnd);
        }
        map[b.id] = merged;
      });
    }
    addList(localBreaks);
    addList(remoteBreaks);
    return order.map(function (id) { return map[id]; });
  }

  function mergeStatusEventsUnion(a, b) {
    var seen = {};
    var combined = (Array.isArray(a) ? a : []).concat(Array.isArray(b) ? b : []);
    return combined.filter(function (ev) {
      if (!ev || !ev.at) return false;
      var key = String(ev.id || (String(ev.type || '') + ':' + String(ev.at)));
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    }).sort(function (x, y) { return (Number(x.at) || 0) - (Number(y.at) || 0); }).slice(-200);
  }

  var isPageUnloading = false;
  var consecutiveGetStateNetErrors = 0;
  var lastStateSyncAlertEmpId = '';

  if (typeof global.addEventListener === 'function') {
    global.addEventListener('beforeunload', function () { isPageUnloading = true; });
    global.addEventListener('pagehide', function () { isPageUnloading = true; });
    global.addEventListener('pageshow', function () { isPageUnloading = false; });
  }

  function isTransientClientOfflineError(errMsg) {
    if (isPageUnloading) return true;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    var low = String(errMsg || '').toLowerCase();
    return low.indexOf('clerk_offline') !== -1 ||
      low.indexOf('appears to be disconnected') !== -1 ||
      low.indexOf('network request failed while offline') !== -1 ||
      low.indexOf('aborterror') !== -1 ||
      low.indexOf('user aborted') !== -1;
  }

  function markSyncAlertsSelfHealedLocal(empId) {
    var s = getState();
    if (!s || !Array.isArray(s.notifications)) return 0;
    var targetId = String(empId || '');
    var healedCount = 0;
    var now = nowMs();
    s.notifications.forEach(function (n) {
      if (!n || n.selfHealed || n.fixedByAntigravity) return;
      var tp = String(n.sentinelType || n.type || '').toLowerCase();
      var isSyncErr = tp === 'api_sync_error' || tp === 'state_sync_failed' || tp === 'status_sync_failed';
      if (!isSyncErr) return;
      if (targetId && n.employeeId && n.employeeId !== targetId) return;
      if ((now - Number(n.dispatchedAt || 0)) > 86400000) return;
      n.selfHealed = true;
      n.selfHealedAt = now;
      n.read = true;
      healedCount++;
    });
    if (healedCount > 0) save();
    return healedCount;
  }

  function reportApiErrorToCommandCenter(path, method, status, errMsg, opts) {
    if (global.SOLARI_QA_RUNNING && !(opts && opts.forceInQa)) return null;
    var cleanPath = String(path || '').split('?')[0];
    if (!cleanPath || cleanPath === '/api/sentinel-alert' || cleanPath === '/api/system/status' || cleanPath.indexOf('/api/system/manual-fix') === 0) return null;
    var upperMethod = String(method || 'GET').toUpperCase();
    var code = Number(status) || 0;
    if (!code && !(opts && opts.forceInQa) && isTransientClientOfflineError(errMsg)) {
      return null;
    }
    var dedupeKey = 'api_err:' + upperMethod + ':' + cleanPath + ':' + (code || 'net');
    var nowReal = Date.now();
    if (apiErrorReportMap[dedupeKey] && (nowReal - apiErrorReportMap[dedupeKey]) < 30000) {
      return null;
    }
    apiErrorReportMap[dedupeKey] = nowReal;
    var activeEmp = getActiveEmployee();
    var is5xx = code >= 500;
    var sType = is5xx ? 'api_http_500' : 'api_sync_error';
    var msg = upperMethod + ' ' + cleanPath + ' failed (' + (code ? ('HTTP ' + code) : 'Network Error') + '): ' + String(errMsg || 'Request failed');
    if (!is5xx && activeEmp && activeEmp.id) {
      lastStateSyncAlertEmpId = activeEmp.id;
    }
    return reportSentinelAlert({
      type: sType,
      sentinelKey: dedupeKey,
      dedupeWindowMs: 30000,
      employeeId: activeEmp ? activeEmp.id : '',
      employeeName: (activeEmp && activeEmp.name) || 'ERP Client',
      employeeEmail: (activeEmp && activeEmp.email) || '',
      title: (is5xx ? ('API HTTP ' + code + ' · ') : 'API Sync Error · ') + upperMethod + ' ' + cleanPath,
      message: msg,
      detail: msg
    });
  }

  function checkActiveOverbreaks(opts) {
    if (!Solari.Time || typeof Solari.Time.getBreakOvertimeInfo !== 'function') return [];
    var s = getState();
    var refNow = (opts && typeof opts.nowMs === 'number') ? opts.nowMs : nowMs();
    var activeEmp = getActiveEmployee();
    var canSeeAll = isSupervisorOrUp();
    var empMap = {};
    (s.employees || []).forEach(function (e) { if (e && e.id) empMap[e.id] = e; });
    var existingNotifs = Array.isArray(s.notifications) ? s.notifications : [];
    var fired = [];
    (s.shifts || []).forEach(function (sh) {
      if (!sh || !sh.id || sh.clockOutMs) return;
      if (!canSeeAll && activeEmp && sh.employeeId !== activeEmp.id) return;
      var activeBrk = (sh.breaks || []).find(function (b) { return b && !b.endMs && !b.isCoaching; });
      if (!activeBrk || !activeBrk.id) return;
      var info = Solari.Time.getBreakOvertimeInfo(activeBrk, refNow);
      if (!info || !info.isOver) return;
      var sKey = 'overbreak:' + sh.id + ':' + activeBrk.id;
      if (reportedOverbreakKeys[sKey]) return;
      if (existingNotifs.some(function (n) { return n && n.sentinelKey === sKey; })) {
        reportedOverbreakKeys[sKey] = refNow;
        return;
      }
      reportedOverbreakKeys[sKey] = refNow;
      var emp = empMap[sh.employeeId] || { id: sh.employeeId, name: sh.employeeId || 'Team Member', email: '' };
      var sType = info.isLunch ? 'overlunch_alert' : 'overbreak_alert';
      var title = (info.isLunch ? 'Overlunch Alert · ' : 'Overbreak Alert · ') + emp.name;
      var overTxt = Solari.Time.formatDuration(info.overMs, false);
      var msg = emp.name + ' exceeded ' + (activeBrk.name || 'Break') + ' (' + info.expectedMinutes + 'm limit) by +' + overTxt + '.';
      var notif = reportSentinelAlert({
        type: sType,
        sentinelKey: sKey,
        dedupeWindowMs: 86400000,
        employeeId: emp.id || '',
        employeeName: emp.name || 'Team Member',
        employeeEmail: emp.email || '',
        title: title,
        message: msg,
        detail: msg
      });
      if (notif) fired.push(notif);
    });
    return fired;
  }

  function checkOverdueShifts(opts) {
    // Timeclock excess / overdue shifts are surfaced in Payroll & Timeclock Monitor as Supervisor/Manager Timeclock Reviews,
    // NOT emitted as Sentinel Bot error alerts or top-banner notifications.
    return [];
  }

  function _legacyCheckOverdueShiftsUnused(opts) {
    if (!Solari.Time || typeof Solari.Time.zonedDateTimeToMs !== 'function') return [];
    var s = getState();
    var refNow = (opts && typeof opts.nowMs === 'number') ? opts.nowMs : nowMs();
    var activeEmp = getActiveEmployee();
    var canSeeAll = isSupervisorOrUp();
    var empMap = {};
    (s.employees || []).forEach(function (e) { if (e && e.id) empMap[e.id] = e; });
    var existingNotifs = Array.isArray(s.notifications) ? s.notifications : [];
    var schedules = Array.isArray(s.schedules) ? s.schedules : [];
    var NET_LIMIT_MS = (8 * 60 + 15) * 60000;
    var SCHED_GRACE_MS = 15 * 60000;
    var fired = [];
    (s.shifts || []).forEach(function (sh) {
      try {
      if (!sh || !sh.id || sh.clockOutMs || !sh.clockInMs) return;
      if (!canSeeAll && activeEmp && sh.employeeId !== activeEmp.id) return;
      var sKey = 'overdue_shift:' + sh.id;
      if (reportedOverdueShiftKeys[sKey]) return;
      if (existingNotifs.some(function (n) { return n && n.sentinelKey === sKey; })) {
        reportedOverdueShiftKeys[sKey] = refNow;
        return;
      }
      var elapsedMs = Math.max(0, refNow - Number(sh.clockInMs));
      if (elapsedMs < 60 * 60000) return;
      var unpaidBrkMs = (sh.breaks || []).reduce(function (acc, b) {
        if (!b || b.paid || !b.startMs) return acc;
        return acc + Math.max(0, (b.endMs ? Number(b.endMs) : refNow) - Number(b.startMs));
      }, 0);
      var netMs = Math.max(0, elapsedMs - unpaidBrkMs);
      var overNet = netMs > NET_LIMIT_MS;

      var overSchedMs = 0;
      var matchedSched = null;
      var defaultTz = Solari.Time.normalizeTimeZone ? Solari.Time.normalizeTimeZone(s.selectedTimezone || 'America/Los_Angeles') : 'America/Los_Angeles';
      for (var i = 0; i < schedules.length; i++) {
        var sc = schedules[i];
        if (!sc || sc.employeeId !== sh.employeeId || !/^\d{4}-\d{2}-\d{2}$/.test(String(sc.dateKey || ''))) continue;
        var scTz = Solari.Time.normalizeTimeZone ? Solari.Time.normalizeTimeZone(sc.timezone || defaultTz) : (sc.timezone || defaultTz);
        var shDk = Solari.Time.getDateKeyInZone(Number(sh.clockInMs), scTz);
        if (sc.dateKey !== shDk) continue;
        var endStr = String(sc.endTime || sc.end || '').trim();
        var startStr = String(sc.startTime || sc.start || '').trim();
        if (!/^([01]?\d|2[0-3]):([0-5]\d)$/.test(endStr)) continue;
        var endMs = Solari.Time.zonedDateTimeToMs(sc.dateKey, endStr, scTz);
        if (!Number.isFinite(endMs) || endMs <= 0) continue;
        if (/^([01]?\d|2[0-3]):([0-5]\d)$/.test(startStr)) {
          var sParts = startStr.split(':').map(Number);
          var eParts = endStr.split(':').map(Number);
          if ((eParts[0] * 60 + (eParts[1] || 0)) <= (sParts[0] * 60 + (sParts[1] || 0))) {
            endMs += 86400000;
          }
        }
        if (refNow > endMs + SCHED_GRACE_MS) {
          overSchedMs = refNow - endMs;
          matchedSched = sc;
        }
        break;
      }

      if (!overNet && !overSchedMs) return;
      reportedOverdueShiftKeys[sKey] = refNow;
      var emp = empMap[sh.employeeId] || { id: sh.employeeId, name: sh.employeeId || 'Team Member', email: '' };
      var elapsedTxt = Solari.Time.formatDuration(elapsedMs, false);
      var netTxt = Solari.Time.formatDuration(netMs, false);
      var reasons = [];
      if (overSchedMs > 0 && matchedSched) {
        reasons.push('+' + Math.round(overSchedMs / 60000) + 'm past scheduled end (' + String(matchedSched.endTime || matchedSched.end) + ' ' + (matchedSched.timezone || defaultTz) + ')');
      }
      if (overNet) {
        reasons.push(netTxt + ' net worked (>8h 15m limit)');
      }
      var msg = emp.name + ' is still clocked in (' + elapsedTxt + ' elapsed, ' + netTxt + ' net): ' + reasons.join(' · ') + '.';
      var notif = reportSentinelAlert({
        type: 'overdue_shift_alert',
        sentinelKey: sKey,
        dedupeWindowMs: 86400000,
        employeeId: emp.id || '',
        employeeName: emp.name || 'Team Member',
        employeeEmail: emp.email || '',
        title: 'Overdue Shift / Missed Clock-Out · ' + emp.name,
        message: msg,
        detail: msg
      });
      if (notif) fired.push(notif);
      } catch (_odShiftErr) {}
    });
    return fired;
  }

  function reportSentinelAlert(payload) {
    var p = payload || {};
    var s = getState();
    var emp = (p.employeeId && (s.employees || []).find(function (e) { return e && e.id === p.employeeId; })) || getActiveEmployee();
    var alertType = String(p.type || 'status_anomaly');
    var empName = String(p.employeeName || (emp && emp.name) || 'Unknown User');
    var empEmail = String(p.employeeEmail || (emp && emp.email) || '');
    var title = String(p.title || (
      alertType === 'auto_sign_out'
        ? ('Sentinel Bot: Automatic Sign-Out (' + empName + ')')
        : alertType === 'unexpected_clock_out'
          ? ('Sentinel Bot: Unexpected Clock-Out (' + empName + ')')
          : ('Sentinel Bot: Unconsented Status Change (' + empName + ')')
    ));
    var detail = String(p.detail || p.message || 'Detected unexpected session or status change without user action.');
    var message = String(p.message || detail);
    var now = nowMs();
    var dk = Solari.Time.getDateKeyInZone(now, s.selectedTimezone || 'Asia/Manila');
    var dedupeWindowMs = Math.max(5000, Math.min(86400000, Number(p.dedupeWindowMs) || 15000));
    var sKey = String(p.sentinelKey || ('sentinel::' + alertType + '::' + (emp ? emp.id : empEmail) + '::' + Math.floor(now / dedupeWindowMs)));

    s.notifications = Array.isArray(s.notifications) ? s.notifications : [];
    var notif = {
      id: uid('notif-sent'),
      dedupeKey: sKey,
      sentinelKey: sKey,
      type: alertType,
      sentinelType: alertType,
      employeeId: emp ? emp.id : '',
      employeeName: empName,
      dateKey: dk,
      timeZone: s.selectedTimezone || 'Asia/Manila',
      title: title,
      message: message,
      channel: 'Sentinel Bot Alert',
      read: false,
      dispatchedAt: now
    };
    var hasDup = s.notifications.some(function (n) {
      if (!n) return false;
      if (p.sentinelKey && n.sentinelKey === p.sentinelKey && (now - Number(n.dispatchedAt || 0)) < dedupeWindowMs) return true;
      return n.dedupeKey === notif.dedupeKey;
    });
    if (!hasDup) {
      s.notifications.unshift(notif);
      if (s.notifications.length > 250) s.notifications.length = 250;
    }
    s.auditTrail = Array.isArray(s.auditTrail) ? s.auditTrail : [];
    s.auditTrail.unshift({
      id: uid('aud-sent'),
      employeeId: emp ? emp.id : '',
      action: 'Sentinel Bot Alert',
      detail: detail,
      actor: 'Solari Sentinel Bot',
      at: now
    });
    save();

    var sentViaApi = false;
    if (isCloudSyncEnabled() && typeof fetch === 'function') {
      var base = getApiBaseUrl();
      if (base) {
        sentViaApi = true;
        var reqBody = JSON.stringify({
          id: notif.id,
          type: alertType,
          sentinelKey: sKey,
          dedupeWindowMs: dedupeWindowMs,
          employeeId: emp ? emp.id : '',
          employeeName: empName,
          employeeEmail: empEmail,
          clerkUserId: p.clerkUserId || (emp && emp.clerkUserId) || (cloudProfile && cloudProfile.clerkUserId) || '',
          fromStatus: p.fromStatus || '',
          toStatus: p.toStatus || '',
          message: message,
          detail: detail,
          title: title
        });
        var tokenPromise = (typeof cloudTokenProvider === 'function')
          ? Promise.resolve(cloudTokenProvider()).catch(function () { return null; })
          : Promise.resolve(null);
        tokenPromise.then(function (tok) {
          var headers = { 'Content-Type': 'application/json' };
          if (tok && tok !== 'cf-access-cookie') headers['Authorization'] = 'Bearer ' + tok;
          return fetch(base + '/api/sentinel-alert', {
            method: 'POST',
            headers: headers,
            body: reqBody,
            keepalive: true
          }).catch(function () {});
        });
      }
    }
    if (sentViaApi) {
      suppressCloudPush = true;
      try {
        notifyListeners();
      } finally {
        suppressCloudPush = false;
      }
    } else {
      notifyListeners();
    }
    return notif;
  }

  function applyRemoteState(remoteState, options) {
    if (!remoteState || !Array.isArray(remoteState.employees) || !remoteState.employees.length) {
      return getState();
    }
    if (remoteState.updatedAt) {
      lastServerUpdatedAt = String(remoteState.updatedAt);
    }
    var opts = options || {};
    var current = getState();
    var targetCheckId = (opts.syncedEmployee && opts.syncedEmployee.id)
      ? opts.syncedEmployee.id
      : resolveSyncedEmployeeId(remoteState.employees, cloudProfile, current.activeEmployeeId);
    var prevMyOpenShift = !opts.syncedEmployee && targetCheckId
      ? (current.shifts || []).find(function (sh) { return sh && sh.employeeId === targetCheckId && !sh.clockOutMs; })
      : null;
    var normalized = normalizeState(JSON.parse(JSON.stringify(remoteState)));
    if (pendingDeletedShiftIds.length) {
      normalized.shifts = (normalized.shifts || []).filter(function (sh) {
        return pendingDeletedShiftIds.indexOf(sh.id) === -1;
      });
    }
    if (pendingDeletedScheduleIds.length) {
      normalized.schedules = (normalized.schedules || []).filter(function (sc) {
        return pendingDeletedScheduleIds.indexOf(sc.id) === -1;
      });
    }
    var nowReal = Date.now();
    Object.keys(recentLocalShifts).forEach(function (sid) {
      if (!recentLocalShifts[sid] || recentLocalShifts[sid].expiresAt <= nowReal) {
        delete recentLocalShifts[sid];
      }
    });
    var remoteDelShMap = {};
    (normalized.deletedShiftIds || []).forEach(function (id) { remoteDelShMap[id] = true; });
    function isRecentProtectedShift(lSh) {
      return Boolean(
        lSh &&
        lSh.id &&
        recentLocalShifts[lSh.id] &&
        recentLocalShifts[lSh.id].expiresAt > nowReal &&
        !remoteDelShMap[lSh.id] &&
        pendingDeletedShiftIds.indexOf(lSh.id) === -1
      );
    }
    var localShiftById = {};
    (current.shifts || []).forEach(function (sh) {
      if (sh && sh.id) localShiftById[sh.id] = sh;
    });
    normalized.shifts = (normalized.shifts || []).map(function (rSh) {
      var lSh = rSh && localShiftById[rSh.id];
      if (!lSh) return rSh;
      var lTs = Number(lSh.updatedAt) || 0;
      var rTs = Number(rSh.updatedAt) || 0;
      var localWins = Boolean(dirtyShiftIds[lSh.id] || (lTs > rTs) || (isRecentProtectedShift(lSh) && lTs >= rTs));
      var lManTs = lSh.manualBreakOverride ? (Number(lSh.manualBreakUpdatedAt) || lTs || 1) : 0;
      var rManTs = rSh.manualBreakOverride ? (Number(rSh.manualBreakUpdatedAt) || rTs || 1) : 0;
      var breakMode = false;
      if (lManTs > 0 || rManTs > 0) {
        if (dirtyShiftIds[lSh.id] || lManTs > rManTs || (lManTs === rManTs && localWins)) {
          breakMode = 'local';
        } else {
          breakMode = 'remote';
        }
      }
      var mergedBreaks = mergeBreaksMonotonic(lSh.breaks, rSh.breaks, breakMode);
      var mergedEvents = mergeStatusEventsUnion(lSh.statusEvents, rSh.statusEvents);
      if (localWins) {
        return Object.assign({}, lSh, { breaks: mergedBreaks, statusEvents: mergedEvents });
      }
      return Object.assign({}, rSh, { breaks: mergedBreaks, statusEvents: mergedEvents });
    });
    (current.shifts || []).forEach(function (lSh) {
      if (!lSh || !lSh.id) return;
      if ((dirtyShiftIds[lSh.id] || isRecentProtectedShift(lSh)) && !remoteDelShMap[lSh.id] && pendingDeletedShiftIds.indexOf(lSh.id) === -1 && !normalized.shifts.some(function (r) { return r && r.id === lSh.id; })) {
        normalized.shifts.unshift(lSh);
      }
    });
    if (pendingDeletedInvoicingIds.length) {
      normalized.invoicingTracker = (normalized.invoicingTracker || []).filter(function (inv) {
        return pendingDeletedInvoicingIds.indexOf(inv.id) === -1;
      });
    }
    var localInvById = {};
    (current.invoicingTracker || []).forEach(function (inv) {
      if (inv && inv.id) localInvById[inv.id] = inv;
    });
    normalized.invoicingTracker = (normalized.invoicingTracker || []).map(function (rInv) {
      var lInv = rInv && localInvById[rInv.id];
      if (!lInv) return rInv;
      if (dirtyInvoicingIds[lInv.id] || ((Number(lInv.updatedAt) || 0) > (Number(rInv.updatedAt) || 0))) {
        return lInv;
      }
      return rInv;
    });
    (current.invoicingTracker || []).forEach(function (lInv) {
      if (!lInv || !lInv.id) return;
      if (dirtyInvoicingIds[lInv.id] && !normalized.invoicingTracker.some(function (r) { return r && r.id === lInv.id; })) {
        normalized.invoicingTracker.unshift(lInv);
      }
    });
    var mergedDelObMap = {};
    []
      .concat(Array.isArray(normalized.deletedFiOutboundIds) ? normalized.deletedFiOutboundIds : [])
      .concat(Array.isArray(current.deletedFiOutboundIds) ? current.deletedFiOutboundIds : [])
      .concat(pendingDeletedFiOutboundIds)
      .forEach(function (id) {
        if (id) mergedDelObMap[String(id)] = true;
      });
    normalized.deletedFiOutboundIds = Object.keys(mergedDelObMap).slice(-1000);
    var localObById = {};
    (current.fiOutboundQueue || []).forEach(function (j) {
      if (j && j.id && !mergedDelObMap[String(j.id)] && !isExcludedRiversideRow(j)) localObById[j.id] = j;
    });
    normalized.fiOutboundQueue = (normalized.fiOutboundQueue || []).filter(function (rOb) {
      return rOb && !isExcludedRiversideRow(rOb) && !mergedDelObMap[String(rOb.id || '')];
    }).map(function (rOb) {
      var lOb = rOb && localObById[rOb.id];
      if (!lOb) return rOb;
      if (dirtyFiOutboundIds[lOb.id] || ((Number(lOb.updatedAt) || 0) > (Number(rOb.updatedAt) || 0))) {
        return lOb;
      }
      return rOb;
    });
    (current.fiOutboundQueue || []).forEach(function (lOb) {
      if (!lOb || !lOb.id) return;
      if (mergedDelObMap[String(lOb.id)] || isExcludedRiversideRow(lOb)) return;
      if (dirtyFiOutboundIds[lOb.id] && !normalized.fiOutboundQueue.some(function (r) { return r && r.id === lOb.id; })) {
        normalized.fiOutboundQueue.unshift(lOb);
      }
    });
    // Merge ARS Outbound telemetry & team-verified Gemini portal guides so local edits survive remote polls
    var curArs = (current.fiArsOutbound && typeof current.fiArsOutbound === 'object') ? current.fiArsOutbound : {};
    var remArs = (normalized.fiArsOutbound && typeof normalized.fiArsOutbound === 'object') ? normalized.fiArsOutbound : {};
    var mergedGuideCache = Object.assign({}, remArs.geminiPortalGuideCache || {}, curArs.geminiPortalGuideCache || {});
    Object.keys(remArs.geminiPortalGuideCache || {}).forEach(function (k) {
      var rG = remArs.geminiPortalGuideCache[k];
      var lG = curArs.geminiPortalGuideCache && curArs.geminiPortalGuideCache[k];
      if (rG && lG && (Number(rG.lastUpdated) || 0) > (Number(lG.lastUpdated) || 0)) {
        mergedGuideCache[k] = rG;
      }
    });
    var mergedDispMap = {};
    (remArs.sessionDispositions || []).concat(curArs.sessionDispositions || []).forEach(function (d) {
      if (!d || !d.at) return;
      mergedDispMap[String(d.at) + '|' + String(d.jobNumber || '')] = d;
    });
    var mergedDisps = Object.keys(mergedDispMap).map(function (k) { return mergedDispMap[k]; })
      .sort(function (a, b) { return Number(a.at || 0) - Number(b.at || 0); })
      .slice(-500);
    var mergedWsMap = {};
    (remArs.workspaceSessions || []).concat(curArs.workspaceSessions || []).forEach(function (ws) {
      if (!ws || !ws.dateKey || (!ws.employeeId && !ws.employeeName)) return;
      var k = String(ws.employeeId || ws.employeeName) + '|' + String(ws.dateKey);
      var prev = mergedWsMap[k];
      if (!prev) {
        mergedWsMap[k] = Object.assign({}, ws);
      } else {
        mergedWsMap[k] = {
          employeeId: prev.employeeId || ws.employeeId || '',
          employeeName: prev.employeeName || ws.employeeName || 'Specialist',
          dateKey: ws.dateKey,
          enteredAt: Math.min(Number(prev.enteredAt || ws.enteredAt || 0) || Date.now(), Number(ws.enteredAt || prev.enteredAt || 0) || Date.now()),
          lastActiveAt: Math.max(Number(prev.lastActiveAt || 0), Number(ws.lastActiveAt || 0))
        };
      }
    });
    var mergedWsSessions = Object.keys(mergedWsMap).map(function (k) { return mergedWsMap[k]; })
      .sort(function (a, b) { return Number(a.lastActiveAt || 0) - Number(b.lastActiveAt || 0); })
      .slice(-400);
    normalized.fiArsOutbound = {
      dailyTarget: Number(remArs.dailyTarget || curArs.dailyTarget || 25),
      sessionDispositions: mergedDisps,
      workspaceSessions: mergedWsSessions,
      rcLastPingAt: Math.max(Number(remArs.rcLastPingAt || 0), Number(curArs.rcLastPingAt || 0)) || Date.now(),
      geminiPortalGuideCache: mergedGuideCache
    };
    if (pendingDeletedWorkspaceLogIds.length) {
      normalized.workspaceLogs = (normalized.workspaceLogs || []).filter(function (w) {
        return w && pendingDeletedWorkspaceLogIds.indexOf(w.id) === -1;
      });
    }
    var localWsById = {};
    (current.workspaceLogs || []).forEach(function (w) {
      if (w && w.id) localWsById[w.id] = w;
    });
    normalized.workspaceLogs = (normalized.workspaceLogs || []).map(function (rWs) {
      var lWs = rWs && localWsById[rWs.id];
      if (!lWs) return rWs;
      if (dirtyWorkspaceLogIds[lWs.id] || ((Number(lWs.updatedAt || lWs.createdAt) || 0) > (Number(rWs.updatedAt || rWs.createdAt) || 0))) {
        return lWs;
      }
      return rWs;
    });
    (current.workspaceLogs || []).forEach(function (lWs) {
      if (!lWs || !lWs.id) return;
      if (dirtyWorkspaceLogIds[lWs.id] && !normalized.workspaceLogs.some(function (r) { return r && r.id === lWs.id; })) {
        normalized.workspaceLogs.unshift(lWs);
      }
    });
    if (pendingDeletedCandidateIds.length) {
      normalized.candidates = (normalized.candidates || []).filter(function (c) {
        return c && pendingDeletedCandidateIds.indexOf(c.id) === -1;
      });
      normalized.contracts = (normalized.contracts || []).filter(function (ctr) {
        return ctr && pendingDeletedCandidateIds.indexOf(ctr.candidateId) === -1;
      });
    }
    var localCandById = {};
    (current.candidates || []).forEach(function (c) {
      if (c && c.id) localCandById[c.id] = c;
    });
    normalized.candidates = (normalized.candidates || []).map(function (rC) {
      var lC = rC && localCandById[rC.id];
      if (!lC) return rC;
      if (dirtyCandidateIds[lC.id] || ((Number(lC.updatedAt) || 0) > (Number(rC.updatedAt) || 0))) {
        return lC;
      }
      return rC;
    });
    (current.candidates || []).forEach(function (lC) {
      if (!lC || !lC.id) return;
      if (dirtyCandidateIds[lC.id] && !normalized.candidates.some(function (r) { return r && r.id === lC.id; })) {
        normalized.candidates.unshift(lC);
      }
    });
    (normalized.candidates || []).forEach(function (c) {
      if (!c || !c.contract) return;
      if (dirtyCandidateIds[c.id] || ((Number(c.updatedAt) || 0) > 0)) {
        var existingCtrIdx = (normalized.contracts || []).findIndex(function (ctr) { return ctr && ctr.candidateId === c.id; });
        if (existingCtrIdx >= 0) {
          if (dirtyCandidateIds[c.id]) normalized.contracts[existingCtrIdx] = c.contract;
        } else {
          normalized.contracts.unshift(c.contract);
        }
      }
    });
    if (pendingDeletedRequisitionIds.length) {
      normalized.requisitions = (normalized.requisitions || []).filter(function (r) {
        return r && pendingDeletedRequisitionIds.indexOf(r.id) === -1;
      });
    }
    var localReqById = {};
    (current.requisitions || []).forEach(function (r) {
      if (r && r.id) localReqById[r.id] = r;
    });
    normalized.requisitions = (normalized.requisitions || []).map(function (rR) {
      var lR = rR && localReqById[rR.id];
      if (!lR) return rR;
      if (dirtyRequisitionIds[lR.id] || ((Number(lR.updatedAt) || 0) > (Number(rR.updatedAt) || 0))) {
        return lR;
      }
      return rR;
    });
    (current.requisitions || []).forEach(function (lR) {
      if (!lR || !lR.id) return;
      if (dirtyRequisitionIds[lR.id] && !normalized.requisitions.some(function (r) { return r && r.id === lR.id; })) {
        normalized.requisitions.unshift(lR);
      }
    });
    syncRequisitionOpenings(null, normalized);
    syncCandidateTrainingArchives(normalized);
    normalizeAllContractsCeo(normalized);
    var localSopById = {};
    (current.customSops || []).forEach(function (sp) { if (sp && sp.id) localSopById[sp.id] = sp; });
    normalized.customSops = (normalized.customSops || []).map(function (rSp) {
      var lSp = rSp && localSopById[rSp.id];
      return (lSp && (Number(lSp.updatedAt) || 0) > (Number(rSp.updatedAt) || 0)) ? lSp : rSp;
    });
    var localResById = {};
    (current.trainingResources || []).forEach(function (tr) { if (tr && tr.id) localResById[tr.id] = tr; });
    normalized.trainingResources = (normalized.trainingResources || []).map(function (rTr) {
      var lTr = rTr && localResById[rTr.id];
      return (lTr && (Number(lTr.updatedAt) || 0) > (Number(rTr.updatedAt) || 0)) ? lTr : rTr;
    });
    var sig = buildRemoteSignature(normalized);

    if (!opts.forceRender && sig === lastRemoteSignature) {
      return current;
    }
    lastRemoteSignature = sig;

    var persistedTheme = null;
    try {
      var tpSync = global.localStorage && global.localStorage.getItem('solari_theme_pref_v1');
      if (tpSync === 'dark' || tpSync === 'light') persistedTheme = tpSync;
    } catch (e) {}
    normalized.theme = persistedTheme || current.theme || normalized.theme;
    normalized.sidebarCollapsed = Boolean(current.sidebarCollapsed);
    normalized.selectedTimezone = current.selectedTimezone || normalized.selectedTimezone;
    normalized.rolePreview = current.rolePreview || null;
    normalized.dismissedBannerKeys = current.dismissedBannerKeys || normalized.dismissedBannerKeys || {};

    var targetActiveId = (opts.syncedEmployee && opts.syncedEmployee.id)
      ? opts.syncedEmployee.id
      : resolveSyncedEmployeeId(normalized.employees, cloudProfile, current.activeEmployeeId);
    if (opts.syncedEmployee && opts.syncedEmployee.id) {
      authenticatedEmployeeId = opts.syncedEmployee.id;
    } else if (!authenticatedEmployeeId && targetActiveId) {
      authenticatedEmployeeId = targetActiveId;
    }
    var preservingImpersonation = Boolean(
      !opts.syncedEmployee &&
      authenticatedEmployeeId &&
      current.activeEmployeeId &&
      current.activeEmployeeId !== authenticatedEmployeeId &&
      normalized.employees.some(function (e) { return e.id === current.activeEmployeeId; })
    );
    normalized.activeEmployeeId = preservingImpersonation ? current.activeEmployeeId : targetActiveId;

    var syncedEmp = normalized.employees.find(function (e) { return e.id === targetActiveId; });
    if (syncedEmp) {
      var empRoles = Array.isArray(syncedEmp.roles) ? syncedEmp.roles : [syncedEmp.role];
      var privileged = empRoles.some(function (r) {
        return r === 'Admin' || r === 'CEO' || r === 'HR' || r === 'Manager' || r === 'Director' || r === 'Executive';
      });
      normalized.workspaceRole = privileged ? 'manager' : 'agent';
    }

    // Fire desktop notifications for newly arrived unread targeted alerts/mentions
    var incomingNotifs = (normalized.notifications || []).filter(function (n) {
      if (!n || n.read || seenNotificationIds[n.id]) return false;
      return !n.employeeId || n.employeeId === targetActiveId;
    });
    (normalized.notifications || []).forEach(function (n) {
      if (n && n.id) seenNotificationIds[n.id] = true;
    });

    state = normalized;
    save();

    if (prevMyOpenShift && !dirtyShiftIds[prevMyOpenShift.id] && Date.now() - lastLocalStatusActionMs > 4000) {
      var nextMyMatch = (state.shifts || []).find(function (sh) { return sh && sh.id === prevMyOpenShift.id; });
      var prevStamp = Number(prevMyOpenShift.updatedAt) || 0;
      var nextStamp = Number(nextMyMatch && nextMyMatch.updatedAt) || Date.now();
      if (nextStamp >= prevStamp && (lastRemoteStatusAlertStamp[prevMyOpenShift.id] || 0) < nextStamp) {
        if ((!nextMyMatch || nextMyMatch.clockOutMs) && !userInitiatedClockOutMap[prevMyOpenShift.id]) {
          lastRemoteStatusAlertStamp[prevMyOpenShift.id] = nextStamp;
          var myEmpOut = (state.employees || []).find(function (e) { return e && e.id === targetActiveId; });
          reportSentinelAlert({
            type: 'unexpected_clock_out',
            employeeId: targetActiveId,
            employeeName: myEmpOut ? myEmpOut.name : '',
            employeeEmail: myEmpOut ? myEmpOut.email : '',
            fromStatus: prevMyOpenShift.loginStatus || 'Work',
            toStatus: 'Clocked Out',
            detail: 'Shift was closed externally without clicking Clock Out (source: ' + ((nextMyMatch && nextMyMatch.lastStatusChangeSource) || 'remote-sync') + ').'
          });
        } else if (nextMyMatch && !nextMyMatch.clockOutMs) {
          var prevOpenBrk = (prevMyOpenShift.breaks || []).find(function (b) { return b && !b.endMs; });
          var nextOpenBrk = (nextMyMatch.breaks || []).find(function (b) { return b && !b.endMs; });
          var prevLbl = prevOpenBrk ? ('Break: ' + prevOpenBrk.name) : (prevMyOpenShift.loginStatus || 'Work');
          var nextLbl = nextOpenBrk ? ('Break: ' + nextOpenBrk.name) : (nextMyMatch.loginStatus || 'Work');
          if (prevLbl !== nextLbl) {
            lastRemoteStatusAlertStamp[prevMyOpenShift.id] = nextStamp;
            var myEmpSt = (state.employees || []).find(function (e) { return e && e.id === targetActiveId; });
            reportSentinelAlert({
              type: 'unexpected_status_change',
              employeeId: targetActiveId,
              employeeName: myEmpSt ? myEmpSt.name : '',
              employeeEmail: myEmpSt ? myEmpSt.email : '',
              fromStatus: prevLbl,
              toStatus: nextLbl,
              detail: 'Status changed without direct user click: ' + prevLbl + ' → ' + nextLbl + ' (source: ' + (nextMyMatch.lastStatusChangeSource || 'remote-sync') + ').'
            });
            if (Solari.UI && typeof Solari.UI.showToast === 'function') {
              Solari.UI.showToast('⚠️ Sentinel Bot Alert: Status changed (' + prevLbl + ' → ' + nextLbl + '). Admin notified.');
            }
          }
        }
      }
    }

    if (incomingNotifs.length && Solari.UI) {
      var rcActiveRemote = isRocketChatActive();
      incomingNotifs.slice(0, 3).forEach(function (n) {
        var isBuiltInChatNotif = n.channel === 'Team Chat Mention' || n.channel === 'Team Chat DM';
        if (rcActiveRemote && isBuiltInChatNotif && !n.fromRocketChat) {
          return;
        }
        if (
          (n.channel === 'Team Chat Mention' || n.channel === 'Team Chat DM' || n.channel === 'Announcement Mention' || n.channel === 'Sentinel Bot Alert' || n.channel === 'Rocket.Chat Message') &&
          typeof Solari.UI.showMentionFloat === 'function'
        ) {
          Solari.UI.showMentionFloat(n);
        }
        if (
          (n.channel === 'Announcement Mention' ||
          n.channel === 'System WFM Watchdog' ||
          n.channel === 'Sentinel Bot Alert' ||
          n.channel === 'Team Chat Mention' ||
          n.channel === 'Team Chat DM') &&
          typeof Solari.UI.notifyDesktop === 'function'
        ) {
          Solari.UI.notifyDesktop(n.title || 'Solari Notification', n.message || '', {
            channel: n.chatChannel || '',
            messageId: n.messageId || '',
            tag: n.id
          });
        }
      });
    }

    var isWorkspaceActive = Boolean(Solari.UI && typeof Solari.UI.getView === 'function' && Solari.UI.getView() === 'agent-workspace');
    if (opts.forceRender || (!hasFocusedFormControl() && !isWorkspaceActive)) {
      suppressCloudPush = true;
      try {
        listeners.forEach(function (fn) {
          fn(state);
        });
      } finally {
        suppressCloudPush = false;
      }
    } else if (Solari.UI && typeof Solari.UI.refreshTopAndAlerts === 'function') {
      Solari.UI.refreshTopAndAlerts(state);
    }
    return state;
  }

  function hasPendingCloudMutations() {
    return Boolean(
      cloudPushNeedsRetry ||
      Object.keys(dirtyShiftIds).length > 0 ||
      Object.keys(dirtyInvoicingIds).length > 0 ||
      Object.keys(dirtyFiOutboundIds).length > 0 ||
      Object.keys(dirtyWorkspaceLogIds).length > 0 ||
      Object.keys(dirtyCandidateIds).length > 0 ||
      Object.keys(dirtyRequisitionIds).length > 0 ||
      pendingDeletedEmployeeIds.length > 0 ||
      pendingDeletedShiftIds.length > 0 ||
      pendingDeletedScheduleIds.length > 0 ||
      pendingDeletedInvoicingIds.length > 0 ||
      pendingDeletedWorkspaceLogIds.length > 0 ||
      pendingDeletedFiOutboundIds.length > 0 ||
      pendingDeletedCandidateIds.length > 0 ||
      pendingDeletedRequisitionIds.length > 0
    );
  }

  function scheduleCloudPushRetry() {
    if (!isCloudSyncEnabled() || cloudPushRetryTimer) return;
    var delay = Math.min(2000 * Math.pow(2, Math.max(0, cloudPushRetryCount - 1)), 30000);
    cloudPushRetryTimer = global.setTimeout(function () {
      cloudPushRetryTimer = null;
      if (hasPendingCloudMutations() && isCloudSyncEnabled()) {
        pushStateToCloud();
      }
    }, delay);
  }

  function cloudFetchJson(path, method, payload) {
    var base = getApiBaseUrl();
    if (typeof global.SOLARI_API_BASE_URL !== 'string' && !base) {
      return Promise.reject(new Error('Cloud sync is not configured'));
    }
    if (typeof cloudTokenProvider !== 'function') {
      return Promise.reject(new Error('Cloud sync is not configured'));
    }
    function doRequest(forceRefresh) {
      var tokenPromise = forceRefresh ? cloudTokenProvider({ forceRefresh: true }) : cloudTokenProvider();
      return Promise.resolve(tokenPromise).then(function (token) {
        if (!token) {
          var noTokErr = new Error('Missing authentication session');
          noTokErr.status = 401;
          throw noTokErr;
        }
        var headers = {
          'Content-Type': 'application/json'
        };
        if (token !== 'cf-access-cookie') {
          lastKnownAuthToken = token;
          headers['Authorization'] = 'Bearer ' + token;
        }
        var upperMethod = String(method || 'GET').toUpperCase();
        var reqUrl = base + path;
        if (upperMethod === 'GET') {
          reqUrl += (reqUrl.indexOf('?') === -1 ? '?_t=' : '&_t=') + Date.now();
        }
        var reqOpts = {
          method: upperMethod,
          cache: 'no-store',
          credentials: 'same-origin',
          headers: headers
        };
        if (payload !== undefined) {
          reqOpts.body = JSON.stringify(payload);
          if (String(path || '').split('?')[0] === '/api/timeclock/sync' && reqOpts.body.length < 60000) {
            reqOpts.keepalive = true;
          }
        }
        return fetch(reqUrl, reqOpts).then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            if (!res.ok) {
              var httpErr = new Error(data.error || ('Cloud sync HTTP ' + res.status));
              httpErr.status = res.status;
              throw httpErr;
            }
            return data;
          });
        });
      });
    }
    return doRequest(false).catch(function (err) {
      if (err && err.status === 401) {
        return doRequest(true).catch(function (err2) {
          if (err2 && err2.status === 401) {
            return new Promise(function (resolve) { global.setTimeout(resolve, 700); }).then(function () {
              return doRequest(true);
            });
          }
          throw err2;
        });
      }
      var isTransient = !err || !err.status || err.status === 409 || err.status === 502 || err.status === 503 || err.status === 504;
      if (isTransient) {
        return new Promise(function (resolve) { global.setTimeout(resolve, 800); }).then(function () {
          return doRequest(false).catch(function (err2) {
            if (err2 && err2.status === 401) {
              return doRequest(true);
            }
            throw err2;
          });
        });
      }
      throw err;
    }).catch(function (finalErr) {
      var cleanP = String(path || '').split('?')[0];
      var upperM = String(method || 'GET').toUpperCase();
      var code = finalErr && Number(finalErr.status);
      var msgText = (finalErr && finalErr.message) || 'Network / sync error';
      if (code >= 500) {
        reportApiErrorToCommandCenter(cleanP, method, code, msgText);
      } else if (!code && cleanP === '/api/state' && upperM === 'GET' && !isTransientClientOfflineError(msgText)) {
        consecutiveGetStateNetErrors++;
        if (consecutiveGetStateNetErrors >= 3) {
          reportApiErrorToCommandCenter(cleanP, method, 0, msgText + ' (' + consecutiveGetStateNetErrors + ' consecutive retries failed)');
        }
      }
      throw finalErr;
    });
  }

  function isTimeclockOnlyPush(meta) {
    if (!meta || meta.forceFull || meta.wasFullSync) return false;
    var hasShiftWork = (meta.dirtyShiftIds && meta.dirtyShiftIds.length > 0) || (meta.deletedShiftIds && meta.deletedShiftIds.length > 0);
    if (!hasShiftWork) return false;
    return !(
      (meta.dirtyInvIds && meta.dirtyInvIds.length) ||
      (meta.dirtyObIds && meta.dirtyObIds.length) ||
      (meta.dirtyWsIds && meta.dirtyWsIds.length) ||
      (meta.dirtyCandIds && meta.dirtyCandIds.length) ||
      (meta.dirtyReqIds && meta.dirtyReqIds.length) ||
      (meta.deletedEmployeeIds && meta.deletedEmployeeIds.length) ||
      (meta.deletedScheduleIds && meta.deletedScheduleIds.length) ||
      (meta.deletedInvIds && meta.deletedInvIds.length) ||
      (meta.deletedCandIds && meta.deletedCandIds.length) ||
      (meta.deletedReqIds && meta.deletedReqIds.length)
    );
  }

  function scheduleCloudPush() {
    if (!isCloudSyncEnabled()) return;
    if (cloudPushTimer) {
      global.clearTimeout(cloudPushTimer);
    }
    cloudPushTimer = global.setTimeout(function () {
      cloudPushTimer = null;
      pushStateToCloud();
    }, 350);
  }

  function uploadBlobFile(fileOrDataUrl, meta) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, offline: true, error: 'Cloud sync is not configured' });
    }
    var m = meta || {};
    var sendDataUrl = function (dataUrl, fileName, mimeType, fileSize) {
      if (!dataUrl) return Promise.resolve({ ok: false, error: 'Missing file data.' });
      return cloudFetchJson('/api/blobs', 'POST', {
        name: fileName || 'attachment',
        mimeType: mimeType || 'application/octet-stream',
        size: fileSize || 0,
        data: dataUrl
      });
    };
    if (typeof fileOrDataUrl === 'string') {
      return sendDataUrl(fileOrDataUrl, m.name, m.mimeType, m.size || fileOrDataUrl.length);
    }
    if (fileOrDataUrl && typeof FileReader === 'function') {
      return new Promise(function (resolve) {
        var r = new FileReader();
        r.onload = function () {
          sendDataUrl(typeof r.result === 'string' ? r.result : '', fileOrDataUrl.name || m.name, fileOrDataUrl.type || m.mimeType, fileOrDataUrl.size || m.size)
            .then(resolve)
            .catch(function (err) { resolve({ ok: false, error: (err && err.message) || 'Upload failed' }); });
        };
        r.onerror = function () { resolve({ ok: false, error: 'Could not read file' }); };
        r.readAsDataURL(fileOrDataUrl);
      });
    }
    return Promise.resolve({ ok: false, error: 'Unsupported file input' });
  }

  function openBlobAttachment(blobId, fileName, fallbackDataUrl) {
    var triggerHref = function (href, name) {
      if (!href || typeof document === 'undefined') return false;
      var a = document.createElement('a');
      a.href = href;
      a.download = name || 'attachment';
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return true;
    };
    if (!blobId) {
      return Promise.resolve(triggerHref(fallbackDataUrl || '', fileName));
    }
    var base = getApiBaseUrl();
    if (!base || typeof cloudTokenProvider !== 'function') {
      return Promise.resolve(triggerHref(fallbackDataUrl || '', fileName));
    }
    return Promise.resolve(cloudTokenProvider()).then(function (tok) {
      var headers = {};
      if (tok && tok !== 'cf-access-cookie') headers['Authorization'] = 'Bearer ' + tok;
      return fetch(base + '/api/blobs/' + encodeURIComponent(blobId), { headers: headers, credentials: 'same-origin' });
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (json) {
      var urlOrData = (json && json.data) || fallbackDataUrl || '';
      return triggerHref(urlOrData, (json && json.name) || fileName);
    }).catch(function () {
      return triggerHref(fallbackDataUrl || '', fileName);
    });
  }

  function stripHeavyBlobData(s) {
    if (!s || typeof s !== 'object') return s;
    var clone = Object.assign({}, s);
    if (Array.isArray(s.candidates)) {
      clone.candidates = s.candidates.map(function (c) {
        if (!c || typeof c !== 'object') return c;
        if (!c.resumeBlobId && !c.examAttachmentBlobId) return c;
        var cc = Object.assign({}, c);
        if (cc.resumeBlobId && cc.resumeData) cc.resumeData = '';
        if (cc.examAttachmentBlobId && cc.examAttachmentData) cc.examAttachmentData = '';
        return cc;
      });
    }
    if (Array.isArray(s.employees)) {
      clone.employees = s.employees.map(function (e) {
        if (!e || !Array.isArray(e.requirementAttachments)) return e;
        var hasBlob = e.requirementAttachments.some(function (a) { return a && a.blobId && a.data; });
        if (!hasBlob) return e;
        var ee = Object.assign({}, e);
        ee.requirementAttachments = e.requirementAttachments.map(function (a) {
          return (a && a.blobId && a.data) ? Object.assign({}, a, { data: '' }) : a;
        });
        return ee;
      });
    }
    if (Array.isArray(s.invoiceArchive)) {
      clone.invoiceArchive = s.invoiceArchive.map(function (rec) {
        if (!rec || !rec.blobId || !rec.fileData) return rec;
        return Object.assign({}, rec, { fileData: '' });
      });
    }
    return clone;
  }

  function buildDeltaCloudState(currentState, dirtySnaps, forceFull) {
    var ds = dirtySnaps || {};
    var shiftMap = ds.shifts || {};
    var invMap = ds.inv || {};
    var obMap = ds.ob || {};
    var wsMap = ds.ws || {};
    var candMap = ds.cand || {};
    var reqMap = ds.req || {};
    var activeEmp = getActiveEmployee();
    var myId = activeEmp ? activeEmp.id : '';
    var isPriv = isSupervisorOrUp();
    var hasDirtyBuckets = Boolean(
      Object.keys(shiftMap).length || Object.keys(invMap).length ||
      Object.keys(obMap).length || Object.keys(wsMap).length ||
      Object.keys(candMap).length || Object.keys(reqMap).length
    );
    var useHotDelta = Boolean(!forceFull && (!isPriv || (!dirtyFullSync && hasDirtyBuckets)));
    if (useHotDelta) {
      var delta = {
        isDelta: true,
        version: currentState.version || 3,
        updatedAt: currentState.updatedAt || new Date().toISOString(),
        activeEmployeeId: currentState.activeEmployeeId,
        selectedTimezone: currentState.selectedTimezone,
        auditTrail: (currentState.auditTrail || []).slice(0, 30),
        notifications: (currentState.notifications || []).slice(0, 40),
        executiveActivityLogs: (currentState.executiveActivityLogs || []).slice(0, 25)
      };
      if (myId && activeEmp) {
        delta.employees = [{ id: activeEmp.id, timezone: activeEmp.timezone, updatedAt: nowMs() }];
      }
      var pickedShifts = (currentState.shifts || []).filter(function (sh) {
        if (!sh || !sh.id) return false;
        if (shiftMap[sh.id]) return true;
        return !isPriv && myId && sh.employeeId === myId && !sh.clockOutMs;
      });
      if (pickedShifts.length || Object.keys(shiftMap).length) delta.shifts = pickedShifts;
      if (Object.keys(invMap).length) {
        delta.invoicingTracker = (currentState.invoicingTracker || []).filter(function (r) { return r && invMap[r.id]; });
      }
      if (Object.keys(obMap).length) {
        delta.fiOutboundQueue = (currentState.fiOutboundQueue || []).filter(function (j) { return j && obMap[j.id]; });
      }
      if (currentState.fiArsOutbound) {
        delta.fiArsOutbound = currentState.fiArsOutbound;
      }
      if (Object.keys(wsMap).length) {
        delta.workspaceLogs = (currentState.workspaceLogs || []).filter(function (w) { return w && wsMap[w.id]; });
      }
      if (Object.keys(candMap).length) {
        delta.candidates = stripHeavyBlobData({ candidates: (currentState.candidates || []).filter(function (c) { return c && candMap[c.id]; }) }).candidates;
      }
      if (Object.keys(reqMap).length) {
        delta.requisitions = (currentState.requisitions || []).filter(function (r) { return r && reqMap[r.id]; });
      }
      if (!isPriv && myId) {
        delta.ptoRequests = (currentState.ptoRequests || []).filter(function (p) { return p && p.employeeId === myId; }).slice(0, 25);
        delta.scheduleSwaps = (currentState.scheduleSwaps || []).filter(function (sw) { return sw && sw.employeeId === myId; }).slice(0, 25);
        delta.payrollDisputes = (currentState.payrollDisputes || []).filter(function (d) { return d && d.employeeId === myId; }).slice(0, 25);
        delta.chatMessages = (currentState.chatMessages || []).slice(0, 35);
      }
      return delta;
    }
    var trimmed = stripHeavyBlobData(currentState);
    trimmed.isDelta = true;
    if (!Object.keys(invMap).length && !pendingDeletedInvoicingIds.length) delete trimmed.invoicingTracker;
    if (!Object.keys(wsMap).length && !pendingDeletedWorkspaceLogIds.length) delete trimmed.workspaceLogs;
    if (!Object.keys(obMap).length && !pendingDeletedFiOutboundIds.length) delete trimmed.fiOutboundQueue;
    if (!Object.keys(candMap).length && !pendingDeletedCandidateIds.length) delete trimmed.candidates;
    if (!Object.keys(reqMap).length && !pendingDeletedRequisitionIds.length) delete trimmed.requisitions;
    return trimmed;
  }

  function pushStateToCloud(options) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ skipped: true });
    if (global.SOLARI_REQUIRE_AUTH === true && !cloudUserSynced) {
      return Promise.resolve({ skipped: 'awaiting-user-sync' });
    }
    if (cloudPushTimer) {
      global.clearTimeout(cloudPushTimer);
      cloudPushTimer = null;
    }
    if (cloudPushRetryTimer) {
      global.clearTimeout(cloudPushRetryTimer);
      cloudPushRetryTimer = null;
    }
    if (cloudPushInFlight) {
      cloudPushQueued = true;
      return Promise.resolve({ queued: true });
    }
    cloudPushInFlight = true;
    var deletedCopy = pendingDeletedEmployeeIds.slice();
    var deletedShiftCopy = pendingDeletedShiftIds.slice();
    var deletedScheduleCopy = pendingDeletedScheduleIds.slice();
    var deletedInvCopy = pendingDeletedInvoicingIds.slice();
    var deletedWsCopy = pendingDeletedWorkspaceLogIds.slice();
    var deletedObCopy = pendingDeletedFiOutboundIds.slice();
    var deletedCandCopy = pendingDeletedCandidateIds.slice();
    var deletedReqCopy = pendingDeletedRequisitionIds.slice();
    var dirtyStampSnapshot = Object.assign({}, dirtyShiftIds);
    var dirtyInvSnapshot = Object.assign({}, dirtyInvoicingIds);
    var dirtyObSnapshot = Object.assign({}, dirtyFiOutboundIds);
    var dirtyWsSnapshot = Object.assign({}, dirtyWorkspaceLogIds);
    var dirtyCandSnapshot = Object.assign({}, dirtyCandidateIds);
    var dirtyReqSnapshot = Object.assign({}, dirtyRequisitionIds);
    var wasFullSync = dirtyFullSync;
    var currentState = getState();
    var activeEmp = getActiveEmployee();
    var callerEmailStr = (cloudProfile && cloudProfile.email) || (activeEmp && activeEmp.email) || '';
    var dirtyShiftKeys = Object.keys(dirtyStampSnapshot);
    var hasShiftMutations = dirtyShiftKeys.length > 0 || deletedShiftCopy.length > 0;
    var hasOtherMutations = Boolean(
      wasFullSync ||
      (options && options.full) ||
      Object.keys(dirtyInvSnapshot).length ||
      Object.keys(dirtyObSnapshot).length ||
      Object.keys(dirtyWsSnapshot).length ||
      Object.keys(dirtyCandSnapshot).length ||
      Object.keys(dirtyReqSnapshot).length ||
      deletedCopy.length ||
      deletedScheduleCopy.length ||
      deletedInvCopy.length ||
      deletedWsCopy.length ||
      deletedObCopy.length ||
      deletedCandCopy.length ||
      deletedReqCopy.length
    );
    var tcSyncSucceeded = false;
    var activeEndpointLabel = hasShiftMutations ? 'POST /api/timeclock/sync' : 'PUT /api/state';
    function clearShiftDeltasLocal(resTc) {
      if (resTc && (resTc.updatedAt || (resTc.state && resTc.state.updatedAt))) {
        lastServerUpdatedAt = String(resTc.updatedAt || resTc.state.updatedAt);
      }
      if (resTc && Array.isArray(resTc.shifts) && resTc.shifts.length) {
        var stTc = getState();
        var byIdTc = {};
        (stTc.shifts || []).forEach(function (sh) { if (sh && sh.id) byIdTc[sh.id] = sh; });
        resTc.shifts.forEach(function (rSh) {
          if (!rSh || !rSh.id) return;
          var lSh = byIdTc[rSh.id];
          if (lSh) {
            var stillNewerLocal = dirtyShiftIds[rSh.id] && dirtyShiftIds[rSh.id] !== dirtyStampSnapshot[rSh.id];
            var ackBreakMode = false;
            if (stillNewerLocal && lSh.manualBreakOverride) {
              ackBreakMode = 'local';
            } else if (rSh.manualBreakOverride) {
              ackBreakMode = 'remote';
            } else if (lSh.manualBreakOverride) {
              ackBreakMode = 'local';
            }
            lSh.breaks = mergeBreaksMonotonic(lSh.breaks, rSh.breaks, ackBreakMode);
            if (rSh.manualBreakOverride && !stillNewerLocal) {
              lSh.manualBreakOverride = true;
              lSh.manualBreakUpdatedAt = rSh.manualBreakUpdatedAt || lSh.manualBreakUpdatedAt || nowMs();
            }
            lSh.statusEvents = mergeStatusEventsUnion(lSh.statusEvents, rSh.statusEvents);
            if ((Number(rSh.updatedAt) || 0) >= (Number(lSh.updatedAt) || 0)) {
              lSh.updatedAt = rSh.updatedAt;
            }
          }
        });
        save();
      }
      Object.keys(dirtyStampSnapshot).forEach(function (sid) {
        if (dirtyShiftIds[sid] === dirtyStampSnapshot[sid]) {
          delete dirtyShiftIds[sid];
        }
      });
      savePersistedDirtyShifts();
      if (deletedShiftCopy.length) {
        pendingDeletedShiftIds = pendingDeletedShiftIds.filter(function (id) {
          return deletedShiftCopy.indexOf(id) === -1;
        });
      }
    }
    function sendFullPutState() {
      activeEndpointLabel = 'PUT /api/state';
      var payloadState = buildDeltaCloudState(currentState, {
        shifts: tcSyncSucceeded ? {} : dirtyStampSnapshot,
        inv: dirtyInvSnapshot,
        ob: dirtyObSnapshot,
        ws: dirtyWsSnapshot,
        cand: dirtyCandSnapshot,
        req: dirtyReqSnapshot
      }, Boolean(options && options.full));
      return cloudFetchJson('/api/state', 'PUT', {
        callerEmail: callerEmailStr,
        deletedEmployeeIds: deletedCopy,
        deletedShiftIds: tcSyncSucceeded ? [] : deletedShiftCopy,
        deletedScheduleIds: deletedScheduleCopy,
        deletedInvoicingIds: deletedInvCopy,
        deletedWorkspaceLogIds: deletedWsCopy,
        deletedFiOutboundIds: deletedObCopy,
        deletedCandidateIds: deletedCandCopy,
        deletedRequisitionIds: deletedReqCopy,
        dirtyShiftIds: tcSyncSucceeded ? [] : dirtyShiftKeys,
        dirtyCandidateIds: Object.keys(dirtyCandSnapshot),
        dirtyRequisitionIds: Object.keys(dirtyReqSnapshot),
        dirtyFiOutboundIds: Object.keys(dirtyObSnapshot),
        state: payloadState
      });
    }
    var pushPromise = hasShiftMutations
      ? cloudFetchJson('/api/timeclock/sync', 'POST', {
          callerEmail: callerEmailStr,
          shifts: (currentState.shifts || []).filter(function (s) { return s && s.id && dirtyStampSnapshot[s.id]; }),
          deletedShiftIds: deletedShiftCopy
        }).then(function (tcRes) {
          tcSyncSucceeded = true;
          clearShiftDeltasLocal(tcRes);
          if (hasOtherMutations) {
            return sendFullPutState();
          }
          return tcRes;
        }).catch(function (tcErr) {
          if (tcErr && tcErr.status === 404) {
            return sendFullPutState();
          }
          throw tcErr;
        })
      : sendFullPutState();
    var runPromise = pushPromise.then(function (res) {
      if (wasFullSync) dirtyFullSync = false;
      if (res && (res.updatedAt || (res.state && res.state.updatedAt))) {
        lastServerUpdatedAt = String(res.updatedAt || res.state.updatedAt);
      }
      if (!tcSyncSucceeded) {
        clearShiftDeltasLocal(res);
      }
      Object.keys(dirtyInvSnapshot).forEach(function (iid) {
        if (dirtyInvoicingIds[iid] === dirtyInvSnapshot[iid]) {
          delete dirtyInvoicingIds[iid];
        }
      });
      Object.keys(dirtyObSnapshot).forEach(function (oid) {
        if (dirtyFiOutboundIds[oid] === dirtyObSnapshot[oid]) {
          delete dirtyFiOutboundIds[oid];
        }
      });
      Object.keys(dirtyWsSnapshot).forEach(function (wid) {
        if (dirtyWorkspaceLogIds[wid] === dirtyWsSnapshot[wid]) {
          delete dirtyWorkspaceLogIds[wid];
        }
      });
      Object.keys(dirtyCandSnapshot).forEach(function (cid) {
        if (dirtyCandidateIds[cid] === dirtyCandSnapshot[cid]) {
          delete dirtyCandidateIds[cid];
        }
      });
      Object.keys(dirtyReqSnapshot).forEach(function (rid) {
        if (dirtyRequisitionIds[rid] === dirtyReqSnapshot[rid]) {
          delete dirtyRequisitionIds[rid];
        }
      });
      if (deletedCopy.length) {
        pendingDeletedEmployeeIds = pendingDeletedEmployeeIds.filter(function (id) {
          return deletedCopy.indexOf(id) === -1;
        });
      }
      if (deletedShiftCopy.length && !tcSyncSucceeded) {
        pendingDeletedShiftIds = pendingDeletedShiftIds.filter(function (id) {
          return deletedShiftCopy.indexOf(id) === -1;
        });
      }
      if (deletedScheduleCopy.length) {
        pendingDeletedScheduleIds = pendingDeletedScheduleIds.filter(function (id) {
          return deletedScheduleCopy.indexOf(id) === -1;
        });
      }
      if (deletedInvCopy.length) {
        pendingDeletedInvoicingIds = pendingDeletedInvoicingIds.filter(function (id) {
          return deletedInvCopy.indexOf(id) === -1;
        });
      }
      if (deletedWsCopy.length) {
        pendingDeletedWorkspaceLogIds = pendingDeletedWorkspaceLogIds.filter(function (id) {
          return deletedWsCopy.indexOf(id) === -1;
        });
      }
      if (deletedObCopy.length) {
        pendingDeletedFiOutboundIds = pendingDeletedFiOutboundIds.filter(function (id) {
          return deletedObCopy.indexOf(id) === -1;
        });
      }
      if (deletedCandCopy.length) {
        pendingDeletedCandidateIds = pendingDeletedCandidateIds.filter(function (id) {
          return deletedCandCopy.indexOf(id) === -1;
        });
      }
      if (deletedReqCopy.length) {
        pendingDeletedRequisitionIds = pendingDeletedRequisitionIds.filter(function (id) {
          return deletedReqCopy.indexOf(id) === -1;
        });
      }
      var wasFailedShiftPush = Boolean(syncFailureAlertSent && Object.keys(dirtyStampSnapshot).length > 0);
      var hadSentSyncFailureAlert = Boolean(syncFailureAlertSent || lastStateSyncAlertEmpId);
      syncFailureAlertSent = false;
      cloudPushNeedsRetry = false;
      cloudPushRetryCount = 0;
      consecutiveGetStateNetErrors = 0;
      cloudSyncStatus = { state: 'synced', lastSyncedAt: Date.now(), error: null };
      if (hadSentSyncFailureAlert) {
        var healEmpId = (activeEmp && activeEmp.id) || lastStateSyncAlertEmpId || '';
        lastStateSyncAlertEmpId = '';
        markSyncAlertsSelfHealedLocal(healEmpId);
      }
      if (wasFailedShiftPush) {
        var stOk = getState();
        var recName = (lastTimeclockAttempt && lastTimeclockAttempt.employeeName) || (activeEmp && activeEmp.name) || 'Team Member';
        var recDetail = recName + ': Deferred timeclock / status update synced successfully to cloud (' + Object.keys(dirtyStampSnapshot).length + ' shift record(s)).';
        stOk.auditTrail = Array.isArray(stOk.auditTrail) ? stOk.auditTrail : [];
        stOk.auditTrail.unshift({
          id: uid('aud-rec'),
          employeeId: (lastTimeclockAttempt && lastTimeclockAttempt.employeeId) || (activeEmp && activeEmp.id) || '',
          action: 'Timeclock / Status Sync Recovered',
          detail: recDetail,
          actor: 'Solari System Monitor',
          at: nowMs()
        });
        if (stOk.auditTrail.length > 250) stOk.auditTrail.length = 250;
        save();
        reportSentinelAlert({
          type: 'status_sync_recovered',
          employeeId: (lastTimeclockAttempt && lastTimeclockAttempt.employeeId) || (activeEmp && activeEmp.id) || '',
          employeeName: recName,
          employeeEmail: (activeEmp && activeEmp.email) || '',
          title: 'Recovered Timeclock / Status Sync · ' + recName,
          message: recDetail,
          detail: recDetail
        });
      } else if (hadSentSyncFailureAlert && activeEmp && activeEmp.id) {
        reportSentinelAlert({
          type: 'state_sync_recovered',
          sentinelKey: 'state_sync_recovered:' + activeEmp.id,
          dedupeWindowMs: 60000,
          employeeId: activeEmp.id,
          employeeName: activeEmp.name || 'Team Member',
          employeeEmail: activeEmp.email || '',
          title: 'Self-Healed Sync · ' + (activeEmp.name || 'Team Member'),
          message: (activeEmp.name || 'Team Member') + ': Cloud state sync recovered automatically.',
          detail: (activeEmp.name || 'Team Member') + ': Cloud state sync recovered automatically.'
        });
      }
      if (res && res.state) {
        lastRemoteSignature = buildRemoteSignature(normalizeState(JSON.parse(JSON.stringify(res.state))));
      }
      return res;
    }).catch(function (err) {
      cloudPushNeedsRetry = true;
      cloudPushRetryCount++;
      cloudSyncStatus = { state: 'error', lastSyncedAt: cloudSyncStatus.lastSyncedAt, error: err && err.message };
      var errStatus = err && Number(err.status);
      var errStrRaw = (err && err.message) || 'Network / sync error';
      var isServer5xx = errStatus >= 500;
      var isClientOffline = !errStatus && isTransientClientOfflineError(errStrRaw);
      var hasPendingShiftErr = Object.keys(dirtyStampSnapshot).length > 0 && !tcSyncSucceeded;
      var shouldAlertPushErr = isServer5xx || (
        !isClientOffline && (
          (hasPendingShiftErr && cloudPushRetryCount >= 2 && (Date.now() - lastSyncFailureAlertAt > 30000)) ||
          (!hasPendingShiftErr && cloudPushRetryCount >= 3 && (Date.now() - lastSyncFailureAlertAt > 45000))
        )
      );
      if (shouldAlertPushErr) {
        lastSyncFailureAlertAt = Date.now();
        if (hasPendingShiftErr) syncFailureAlertSent = true;
        if (activeEmp && activeEmp.id) lastStateSyncAlertEmpId = activeEmp.id;
        var errStr = errStrRaw;
        var att = lastTimeclockAttempt || {
          employeeId: activeEmp ? activeEmp.id : '',
          employeeName: activeEmp ? activeEmp.name : 'Team Member',
          actionLabel: 'State Sync'
        };
        var failLabel = hasPendingShiftErr ? att.actionLabel : 'Workspace State Sync';
        var failType = isServer5xx ? 'api_http_500' : (hasPendingShiftErr ? 'status_sync_failed' : 'state_sync_failed');
        var failMsg = att.employeeName + ': ' + activeEndpointLabel + ' failed while syncing ' + failLabel + ' (' + (errStatus ? ('HTTP ' + errStatus + ' · ') : '') + errStr + ') — retry #' + cloudPushRetryCount + ' queued.';
        var stFail = getState();
        stFail.auditTrail = Array.isArray(stFail.auditTrail) ? stFail.auditTrail : [];
        stFail.auditTrail.unshift({
          id: uid('aud-syncfail'),
          employeeId: att.employeeId || '',
          action: hasPendingShiftErr ? 'Timeclock / Status Sync Failed' : 'Cloud State Sync Failed',
          detail: failMsg,
          actor: 'Solari System Monitor',
          at: nowMs()
        });
        if (stFail.auditTrail.length > 250) stFail.auditTrail.length = 250;
        save();
        reportSentinelAlert({
          type: failType,
          sentinelKey: failType + ':' + activeEndpointLabel + ':' + (att.employeeId || 'global'),
          dedupeWindowMs: 30000,
          employeeId: att.employeeId || '',
          employeeName: att.employeeName || 'Team Member',
          employeeEmail: (activeEmp && activeEmp.email) || '',
          title: (isServer5xx ? ('HTTP ' + errStatus + ' Sync Failure · ') : (hasPendingShiftErr ? 'Failed Timeclock / Status Sync · ' : 'Cloud State Sync Failed · ')) + (att.employeeName || 'Team Member'),
          message: failMsg,
          detail: failMsg
        });
      }
      scheduleCloudPushRetry();
      return { ok: false, error: err && err.message };
    }).finally(function () {
      cloudPushInFlight = false;
      activePushPromise = null;
      if (cloudPushQueued) {
        cloudPushQueued = false;
        pushStateToCloud();
      }
    });
    activePushPromise = runPromise;
    return runPromise;
  }

  function fetchCloudState(options) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ skipped: true });
    if (global.SOLARI_REQUIRE_AUTH === true && !cloudUserSynced) {
      if (cloudProfile && !cloudUserSyncInFlight) {
        return syncUserWithCloud(cloudProfile);
      }
      return Promise.resolve({ skipped: 'awaiting-user-sync' });
    }
    if (cloudPushInFlight || cloudPushTimer || cloudFetchInFlight) {
      return Promise.resolve({ skipped: 'sync-busy' });
    }
    if (hasPendingCloudMutations()) {
      return pushStateToCloud().then(function (pushRes) {
        if (pushRes && pushRes.ok && pushRes.state && options && options.forceRender) {
          applyRemoteState(pushRes.state, options);
        }
        return pushRes;
      });
    }
    cloudFetchInFlight = true;
    var seqAtStart = localStateMutationSeq;
    var fetchPath = '/api/state';
    if (lastServerUpdatedAt && !(options && options.full)) {
      fetchPath += '?since=' + encodeURIComponent(lastServerUpdatedAt);
    }
    return cloudFetchJson(fetchPath, 'GET').then(function (res) {
      if (consecutiveGetStateNetErrors > 0) {
        consecutiveGetStateNetErrors = 0;
        var activeEmpGet = getActiveEmployee();
        markSyncAlertsSelfHealedLocal(activeEmpGet && activeEmpGet.id);
      }
      cloudSyncStatus = { state: 'synced', lastSyncedAt: Date.now(), error: null };
      if (res && res.unchanged) {
        return res;
      }
      if (res && res.state && localStateMutationSeq === seqAtStart && !cloudPushInFlight && !cloudPushTimer) {
        applyRemoteState(res.state, options);
      }
      return res;
    }).catch(function (err) {
      cloudSyncStatus = { state: 'error', lastSyncedAt: cloudSyncStatus.lastSyncedAt, error: err && err.message };
      return { ok: false, error: err && err.message };
    }).finally(function () {
      cloudFetchInFlight = false;
    });
  }

  function syncUserWithCloud(profile) {
    if (!profile) return Promise.resolve(null);
    cloudProfile = profile;
    if (!isCloudSyncEnabled()) {
      return Promise.resolve(syncAuthenticatedUser(profile));
    }
    cloudUserSynced = false;
    cloudUserSyncInFlight = true;
    var preSyncLocal = getState();
    return cloudFetchJson('/api/sync-user', 'POST', {
      email: profile.email || '',
      firstName: profile.firstName || '',
      lastName: profile.lastName || '',
      name: profile.name || '',
      role: profile.role || '',
      department: profile.department || '',
      location: profile.location || '',
      employeeId: profile.employeeId || '',
      hourlyRate: profile.hourlyRate || 0
    }).then(function (res) {
      cloudSyncStatus = { state: 'synced', lastSyncedAt: Date.now(), error: null };
      if (!res || !res.state) {
        return syncAuthenticatedUser(profile);
      }

      var syncedEmp = res.employee || null;
      var serverState = res.state;
      var deletedLookup = {};
      (serverState.deletedEmployeeIds || []).forEach(function (id) { deletedLookup[id] = true; });

      // Preserve any locally created non-placeholder employees/shifts if caller is privileged
      var syncedRoles = syncedEmp && Array.isArray(syncedEmp.roles) ? syncedEmp.roles : [];
      var isPriv = syncedRoles.some(function (r) {
        return r === 'Admin' || r === 'CEO' || r === 'HR' || r === 'Manager';
      });
      var pushedLocalCarryover = false;

      if (isPriv && preSyncLocal && Array.isArray(preSyncLocal.employees)) {
        preSyncLocal.employees.forEach(function (locEmp) {
          if (!locEmp || !locEmp.id || deletedLookup[locEmp.id]) return;
          if (locEmp.id === 'emp-admin' && String(locEmp.email || '').toLowerCase() === 'ceo@solari.work') return;
          var locEmail = String(locEmp.email || '').trim().toLowerCase();
          var existsOnServer = (serverState.employees || []).some(function (srvEmp) {
            return srvEmp.id === locEmp.id ||
              (locEmp.clerkUserId && srvEmp.clerkUserId === locEmp.clerkUserId) ||
              (locEmail && String(srvEmp.email || '').trim().toLowerCase() === locEmail);
          });
          if (!existsOnServer) {
            serverState.employees.push(locEmp);
            pushedLocalCarryover = true;
          }
        });
      }

      if (syncedEmp && syncedEmp.id && preSyncLocal && Array.isArray(preSyncLocal.shifts)) {
        var delShLookup = {};
        (serverState.deletedShiftIds || []).forEach(function (id) { delShLookup[id] = true; });
        serverState.shifts = Array.isArray(serverState.shifts) ? serverState.shifts : [];
        preSyncLocal.shifts.forEach(function (locSh) {
          if (!locSh || !locSh.id || locSh.employeeId !== syncedEmp.id || delShLookup[locSh.id]) return;
          var ageMs = Date.now() - (Number(locSh.updatedAt || locSh.clockInMs) || 0);
          var srvIdx = serverState.shifts.findIndex(function (srvSh) { return srvSh && srvSh.id === locSh.id; });
          if (srvIdx === -1) {
            if (!locSh.clockOutMs && ageMs <= 90000) {
              markShiftDirty(locSh);
              serverState.shifts.unshift(locSh);
              pushedLocalCarryover = true;
            }
          } else if (ageMs <= 12 * 3600000 && ((Number(locSh.updatedAt) || 0) > (Number(serverState.shifts[srvIdx].updatedAt) || 0) || dirtyShiftIds[locSh.id])) {
            var srvSh = serverState.shifts[srvIdx];
            var locOpenBrk = (locSh.breaks || []).find(function (b) { return b && !b.endMs; });
            var srvOpenBrk = (srvSh.breaks || []).find(function (b) { return b && !b.endMs; });
            var differs = (locSh.loginStatus || 'Work') !== (srvSh.loginStatus || 'Work') ||
              Boolean(locSh.clockOutMs) !== Boolean(srvSh.clockOutMs) ||
              (locOpenBrk ? locOpenBrk.id : '') !== (srvOpenBrk ? srvOpenBrk.id : '');
            if (differs) {
              markShiftDirty(locSh);
              serverState.shifts[srvIdx] = locSh;
              pushedLocalCarryover = true;
            }
          }
        });
      }

      applyRemoteState(serverState, { syncedEmployee: syncedEmp, forceRender: true });
      cloudUserSynced = true;
      cloudUserSyncInFlight = false;
      if (pushedLocalCarryover || hasPendingCloudMutations()) {
        pushStateToCloud();
      }
      if (isCloudSyncEnabled() && Solari.ChatRealtime && Solari.ChatRealtime.connect) {
        Solari.ChatRealtime.connect();
      }
      return getActiveEmployee();
    }).catch(function () {
      cloudUserSyncInFlight = false;
      return syncAuthenticatedUser(profile);
    });
  }

  function getCloudSyncStatus() {
    return cloudSyncStatus;
  }

  function provisionClerkUser(empOrPayload) {
    var payload = null;
    if (typeof empOrPayload === 'string') {
      payload = state.employees.find(function (e) { return e.id === empOrPayload; }) || null;
    } else if (empOrPayload && typeof empOrPayload === 'object') {
      payload = empOrPayload;
    }
    if (!payload || !payload.email) {
      return Promise.resolve({ ok: false, provisioned: false, reason: 'invalid_employee', error: 'Employee email is required.' });
    }
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, provisioned: false, reason: 'disabled' });
    }
    var redirectUrl = (global.location && global.location.origin && global.location.origin.indexOf('http') === 0)
      ? (global.location.origin + '/')
      : 'https://erp.solaristaffing.net/';
    return cloudFetchJson('/api/provision-clerk-user', 'POST', {
      employeeId: payload.id || '',
      empNumber: payload.employeeId || '',
      email: payload.email || '',
      firstName: payload.firstName || '',
      lastName: payload.lastName || '',
      name: payload.name || '',
      role: payload.role || 'Staff',
      roles: Array.isArray(payload.roles) ? payload.roles : [payload.role || 'Staff'],
      assignedClient: payload.assignedClient || 'iPermit',
      manager: payload.manager || '',
      redirectUrl: redirectUrl,
      sendInviteEmail: true
    }).then(function (res) {
      if (res && res.clerkUserId) {
        var targetEmail = String(payload.email || '').trim().toLowerCase();
        var targetEmp = state.employees.find(function (e) {
          return (payload.id && e.id === payload.id) || (targetEmail && String(e.email || '').trim().toLowerCase() === targetEmail);
        });
        if (targetEmp && targetEmp.clerkUserId !== res.clerkUserId) {
          targetEmp.clerkUserId = res.clerkUserId;
          notifyListeners();
        }
      }
      return res || { ok: false, provisioned: false, reason: 'empty_response' };
    }).catch(function (err) {
      return {
        ok: false,
        provisioned: false,
        reason: 'error',
        error: (err && err.message) || 'Clerk provisioning request failed.'
      };
    });
  }

  function applyEmployeeVpnPatch(empId, vpnObj) {
    if (!empId) return null;
    var emp = (state.employees || []).find(function (e) { return e && e.id === empId; });
    if (!emp) return null;
    var info = vpnObj && typeof vpnObj === 'object' ? vpnObj : {};
    emp.vpnClientId = String(info.vpnClientId || info.id || '').trim();
    emp.vpnClientName = String(info.vpnClientName || info.name || '').trim();
    emp.vpnAddress = String(info.vpnAddress || info.address || '').trim();
    emp.vpnEnabled = emp.vpnClientId ? (info.vpnEnabled !== false && info.enabled !== false) : false;
    emp.vpnUpdatedAt = info.vpnUpdatedAt || nowMs();
    save();
    notifyListeners();
    return emp;
  }

  function provisionEmployeeVpn(empId) {
    if (!empId) return Promise.resolve({ ok: false, error: 'Employee ID is required.' });
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/vpn/provision', 'POST', { employeeId: empId }).then(function (res) {
      if (res && res.ok && res.vpn) applyEmployeeVpnPatch(empId, res.vpn);
      return res || { ok: false, error: 'Empty response from VPN provisioning endpoint.' };
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to provision US WireGuard VPN peer.' };
    });
  }

  function getEmployeeVpnConfig(empId) {
    if (!empId) return Promise.resolve({ ok: false, error: 'Employee ID is required.' });
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/vpn/config?employeeId=' + encodeURIComponent(empId), 'GET').then(function (res) {
      return res || { ok: false, error: 'Empty response from VPN config endpoint.' };
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to download VPN profile.' };
    });
  }

  function toggleEmployeeVpn(empId, enabled) {
    if (!empId) return Promise.resolve({ ok: false, error: 'Employee ID is required.' });
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/vpn/toggle', 'POST', { employeeId: empId, enabled: Boolean(enabled) }).then(function (res) {
      if (res && res.ok && res.vpn) applyEmployeeVpnPatch(empId, res.vpn);
      return res || { ok: false, error: 'Empty response from VPN toggle endpoint.' };
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to toggle VPN access.' };
    });
  }

  function revokeEmployeeVpn(empId) {
    if (!empId) return Promise.resolve({ ok: false, error: 'Employee ID is required.' });
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/vpn/client?employeeId=' + encodeURIComponent(empId), 'DELETE').then(function (res) {
      if (res && res.ok) {
        applyEmployeeVpnPatch(empId, { vpnClientId: '', vpnClientName: '', vpnAddress: '', vpnEnabled: false, vpnUpdatedAt: nowMs() });
      }
      return res || { ok: false, error: 'Empty response from VPN revoke endpoint.' };
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to revoke VPN peer.' };
    });
  }

  function getSystemControlStatus() {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/system/status', 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to fetch Command Center status.' };
    });
  }

  function setVpnRoutingMode(payload) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/system/vpn-mode', 'POST', payload || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to update VPN routing mode.' };
    });
  }

  function bulkToggleVpnPeers(action) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/system/vpn-peers-bulk', 'POST', { action: action }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to toggle WireGuard peers.' };
    });
  }

  function testResidentialProxy() {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/system/proxy-test', 'POST', {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to run Residential Proxy live test.' };
    });
  }

  function getRocketChatUpdaterStatus() {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/system/rocketchat/status', 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to check Rocket.Chat updater status.' };
    });
  }

  function triggerRocketChatUpdate(payload) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/system/rocketchat/update', 'POST', payload || { targetVersion: 'latest' }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to queue Rocket.Chat update.' };
    });
  }

  function runTimeclockMonitorAudit() {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/monitor/timeclock-audit', 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to run Payroll & Timeclock Monitor audit.' };
    });
  }

  function runSyncIntegrityAudit() {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/monitor/sync-integrity', 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to run Sync & Bug Monitor audit.' };
    });
  }

  function clearSyncIntegrityMonitor(scope) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/monitor/sync-integrity/clear', 'POST', { scope: scope || 'bugs' }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to clear Sync & Bug Monitor logs.' };
    });
  }

  function fixCapturedBug(bugId) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/monitor/sync-integrity/fix-bug', 'POST', { bugId: String(bugId || '') }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to auto-heal captured bug.' };
    });
  }

  function getSignedPublicReportLink(kind, params) {
    var endpoint = kind === 'invoicing' ? '/api/reporting/invoicing-daily-link' : '/api/reporting/fi-daily-link';
    var p = params || {};
    var qs = [];
    if (p.date) qs.push('date=' + encodeURIComponent(p.date));
    if (p.start) qs.push('start=' + encodeURIComponent(p.start));
    if (p.end) qs.push('end=' + encodeURIComponent(p.end));
    if (p.tz) qs.push('tz=' + encodeURIComponent(p.tz));
    if (p.track) qs.push('track=' + encodeURIComponent(p.track));
    var path = endpoint + (qs.length ? ('?' + qs.join('&')) : '');
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson(path, 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to generate signed client preview link.' };
    });
  }

  var clientBugRateMap = {};
  function reportClientBug(payload) {
    try {
      if (!isCloudSyncEnabled() || !cloudUserSynced) return Promise.resolve({ skipped: true });
      var p = payload || {};
      var msg = String(p.message || '').trim().slice(0, 400);
      if (!msg) return Promise.resolve({ skipped: true });
      var sig = String(p.kind || 'js_error') + '::' + msg.slice(0, 120);
      var nowT = Date.now();
      if (clientBugRateMap[sig] && (nowT - clientBugRateMap[sig]) < 60000) {
        return Promise.resolve({ throttled: true });
      }
      clientBugRateMap[sig] = nowT;
      var activeEmp = getActiveEmployee();
      var body = {
        kind: String(p.kind || 'js_error').slice(0, 40),
        message: msg,
        stack: String(p.stack || '').slice(0, 800),
        source: String(p.source || '').slice(0, 220),
        view: String(p.view || (global.location && global.location.hash) || '').slice(0, 80),
        url: String((global.location && global.location.href) || '').slice(0, 220),
        actorName: (activeEmp && activeEmp.name) || '',
        actorRole: (activeEmp && activeEmp.role) || '',
        appEnv: String(global.SOLARI_ENV || 'prod'),
        at: nowT
      };
      return cloudFetchJson('/api/monitor/client-bug', 'POST', body).catch(function () {
        return { ok: false };
      });
    } catch (_e) {
      return Promise.resolve({ ok: false });
    }
  }

  function runTimeclockMonitorRepair(payload) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/monitor/timeclock-repair', 'POST', payload || { mode: 'auto_safe' }).then(function (res) {
      if (res && res.ok && !((payload || {}).dryRun) && Number(res.fixedCount || 0) > 0 && typeof fetchCloudState === 'function') {
        fetchCloudState({ full: true });
      }
      return res;
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to run Payroll & Timeclock repair.' };
    });
  }

  function toggleTimeclockMonitorAutoHeal(enabled) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/monitor/timeclock-repair', 'POST', { action: 'toggle_auto_heal', enabled: Boolean(enabled) }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to toggle Timeclock Auto-Heal Watchdog.' };
    });
  }

  function archiveTimeclockFinding(payload) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    var p = payload || {};
    return cloudFetchJson('/api/monitor/timeclock-repair', 'POST', {
      action: p.action || 'archive_finding',
      findingId: p.findingId || '',
      finding: p.finding || null
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to update timeclock archive.' };
    });
  }

  function getAiInterviewOrigin() {
    if (typeof global !== 'undefined' && global.location && global.location.origin && global.location.origin.indexOf('http') === 0) {
      return global.location.origin;
    }
    return (typeof global !== 'undefined' && global.SOLARI_ENV === 'qa')
      ? 'https://qa.solaristaffing.net'
      : 'https://erp.solaristaffing.net';
  }

  function generateSecureInviteToken() {
    var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    var out = 'sol_';
    try {
      if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
        var bytes = new Uint8Array(18);
        global.crypto.getRandomValues(bytes);
        for (var i = 0; i < bytes.length; i++) out += alphabet[bytes[i] % alphabet.length];
        return out;
      }
    } catch (e) {}
    for (var j = 0; j < 18; j++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
    return out;
  }

  function inferAiInterviewLevel(cand, req) {
    var title = String((req && req.title) || (cand && cand.roleApplied) || (cand && cand.currentRole) || '').toLowerCase();
    if (title.indexOf('manager') !== -1) return 'manager';
    if (title.indexOf('supervisor') !== -1 || title.indexOf('team lead') !== -1) return 'supervisor';
    return 'agent';
  }

  function createAiInterviewSession(candId, options) {
    var opts = options || {};
    var s = getState();
    var c = (s.candidates || []).find(function (item) { return item && item.id === candId; });
    if (!c) return Promise.resolve({ ok: false, error: 'Candidate not found.' });
    var req = (s.requisitions || []).find(function (r) { return r && r.id === c.reqId; }) || null;
    var level = ['agent', 'supervisor', 'manager'].indexOf(String(opts.level || '').toLowerCase()) !== -1
      ? String(opts.level).toLowerCase()
      : inferAiInterviewLevel(c, req);
    var sessionId = 'int_' + nowMs().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
    var inviteToken = generateSecureInviteToken();
    var origin = getAiInterviewOrigin();
    var inviteUrl = origin + '/interview.html?token=' + encodeURIComponent(inviteToken);
    var nowIso = new Date(nowMs()).toISOString();
    var expiresIso = new Date(nowMs() + 24 * 60 * 60 * 1000).toISOString();
    var actor = getActiveEmployee();
    var roleApplied = (req && req.title) || c.roleApplied || 'General Pool';
    var clientName = (req && req.client) || c.client || 'Solari Staffing';

    var localRecord = {
      sessionId: sessionId,
      inviteToken: inviteToken,
      level: level,
      templateId: 'tpl_' + level + '_v1',
      inviteUrl: inviteUrl,
      status: 'invited',
      invitedAt: nowIso,
      expiresAt: expiresIso,
      maxAttempts: 1,
      attemptCount: 0,
      invitedBy: (actor && actor.name) || 'Recruiter',
      completedAt: null,
      overallScore: null,
      recommendation: null,
      summary: '',
      salaryExtracted: '',
      startDateExtracted: '',
      tabSwitchCount: 0,
      emailSent: false,
      emailSentAt: null
    };

    function applySessionToCandidate(rec) {
      var stNow = getState();
      var candRef = (stNow.candidates || []).find(function (item) { return item && item.id === candId; });
      if (!candRef) return;
      candRef.aiInterview = Object.assign({}, localRecord, rec || {});
      if (opts.moveAppliedToScreening && candRef.stage === 'Applied') {
        candRef.stage = 'Screening';
      }
      candRef.updatedAt = nowMs();
      markCandidateDirty(candRef);
      stNow.auditTrail = stNow.auditTrail || [];
      stNow.auditTrail.unshift({
        id: uid('aud'),
        employeeId: actor ? actor.id : '',
        action: 'AI Interview Link Generated',
        detail: candRef.name + ' (' + level.toUpperCase() + ' · ' + roleApplied + ') · Session ' + candRef.aiInterview.sessionId,
        actor: actor ? actor.name : 'Recruiter',
        at: nowMs()
      });
      save();
      notifyListeners();
      if (isCloudSyncEnabled()) pushStateToCloud();
    }

    if (isCloudSyncEnabled()) {
      return cloudFetchJson('/api/interviews/sessions', 'POST', {
        candidateId: c.id,
        reqId: c.reqId || '',
        level: level,
        candidateName: c.name || '',
        candidateEmail: c.email || '',
        roleApplied: roleApplied,
        client: clientName,
        origin: origin,
        moveAppliedToScreening: Boolean(opts.moveAppliedToScreening)
      }).then(function (res) {
        if (res && res.ok && res.session) {
          applySessionToCandidate({
            sessionId: res.session.id || sessionId,
            inviteToken: res.session.invite_token || inviteToken,
            level: res.session.level || level,
            templateId: res.session.template_id || ('tpl_' + level + '_v1'),
            inviteUrl: res.session.invite_url || inviteUrl,
            status: res.session.status || 'invited',
            invitedAt: res.session.created_at || nowIso,
            expiresAt: res.session.expires_at || expiresIso,
            maxAttempts: Number(res.session.max_attempts || 1),
            attemptCount: Number(res.session.attempt_count || 0)
          });
          return { ok: true, aiInterview: c.aiInterview, session: res.session, source: 'cloud' };
        }
        applySessionToCandidate(localRecord);
        return { ok: true, aiInterview: c.aiInterview, source: 'local-fallback', warning: (res && res.error) || '' };
      }).catch(function () {
        applySessionToCandidate(localRecord);
        return { ok: true, aiInterview: c.aiInterview, source: 'local-fallback' };
      });
    }

    applySessionToCandidate(localRecord);
    return Promise.resolve({ ok: true, aiInterview: c.aiInterview, source: 'local' });
  }

  function sendAiInterviewInviteEmail(candId) {
    var s = getState();
    var c = (s.candidates || []).find(function (item) { return item && item.id === candId; });
    if (!c) return Promise.resolve({ ok: false, error: 'Candidate not found.' });
    if (!c.email) return Promise.resolve({ ok: false, error: 'Candidate does not have an email address on file.' });
    if (!c.aiInterview || !c.aiInterview.inviteUrl) {
      return Promise.resolve({ ok: false, error: 'Generate an AI Interview Link first.' });
    }
    var req = (s.requisitions || []).find(function (r) { return r && r.id === c.reqId; }) || null;
    if (!isCloudSyncEnabled() && !global.SOLARI_API_BASE_URL) {
      return Promise.resolve({ ok: false, offline: true, error: 'Email dispatch requires hosted QA/Prod Worker login.' });
    }
    return cloudFetchJson('/api/interviews/sessions/' + encodeURIComponent(c.aiInterview.sessionId) + '/email-invite', 'POST', {
      candidateId: c.id,
      candidateName: c.name || '',
      candidateEmail: c.email || '',
      roleApplied: (req && req.title) || c.roleApplied || 'Open Role',
      client: (req && req.client) || c.client || 'Solari Staffing',
      level: c.aiInterview.level || 'agent',
      inviteUrl: c.aiInterview.inviteUrl,
      inviteToken: c.aiInterview.inviteToken
    }).then(function (res) {
      if (res && res.emailSent) {
        c.aiInterview.emailSent = true;
        c.aiInterview.emailSentAt = res.sentAt || new Date(nowMs()).toISOString();
        c.aiInterview.emailProvider = res.provider || 'cloudflare_email_service';
        c.aiInterview.emailError = '';
        c.updatedAt = nowMs();
        markCandidateDirty(c);
        save();
        notifyListeners();
        if (isCloudSyncEnabled()) pushStateToCloud();
      } else if (res && res.error) {
        c.aiInterview.emailError = String(res.error);
        save();
        notifyListeners();
      }
      return res || { ok: false, emailSent: false, error: 'Empty response from email endpoint.' };
    }).catch(function (err) {
      return { ok: false, emailSent: false, error: (err && err.message) || 'Failed to send AI interview invite email.' };
    });
  }

  function buildSignedPositionSnapshot(c, req, opts) {
    var o = opts || {};
    var ctr = (c && c.contract) || {};
    var r = req || {};
    var posTitle = String(ctr.roleTitle || r.title || (c && c.roleApplied) || 'Operations Specialist').trim();
    var titleLow = posTitle.toLowerCase();
    var roleLevel = String(o.roleTrack || (/(manager|director)/.test(titleLow) ? 'Manager' : (/(supervisor|team lead|ops lead)/.test(titleLow) ? 'Supervisor' : 'Agent'))).trim();
    var clientName = String(ctr.client || r.client || (c && c.client) || 'iPermit').trim();
    var wfName = String(ctr.workflowName || r.assignedWorkflow || (c && c.workflow) || 'General').trim();
    var stipendAmt = ctr.includeInternetStipend === false
      ? 0
      : Math.max(0, Number(ctr.internetStipendAmount !== undefined ? ctr.internetStipendAmount : (r.internetStipendAmount || 0)) || 0);
    return {
      positionTitle: posTitle,
      roleLevel: roleLevel,
      client: clientName,
      workflow: wfName,
      manager: String(r.hiringManager || ctr.reportingManager || 'Operations Lead').trim(),
      shiftSchedule: String(ctr.shiftSchedule || r.shiftSchedule || (clientName.toLowerCase().indexOf('ipermit') !== -1 ? 'Mon–Fri · US Pacific Time (PT)' : 'Mon–Fri · Standard Shift')).trim(),
      startDate: String(o.startDate || (c && c.trainingStartDate) || ctr.startDate || '').trim(),
      monthlyCompensation: Math.max(0, Number(ctr.salaryOffered || r.salaryOffered || 0) || 0),
      internetStipendAmount: stipendAmt,
      department: String(r.department || 'Delivery').trim(),
      location: String(r.location || 'Remote (PH)').trim()
    };
  }

  function createOnboardingSession(candId, options) {
    var opts = options || {};
    var s = getState();
    var c = (s.candidates || []).find(function (item) { return item && item.id === candId; });
    if (!c) return Promise.resolve({ ok: false, error: 'Candidate not found.' });
    var req = (s.requisitions || []).find(function (r) { return r && r.id === c.reqId; }) || null;
    var signedPosition = opts.signedPosition || buildSignedPositionSnapshot(c, req, opts);
    var roleTrack = String(opts.roleTrack || signedPosition.roleLevel || 'Agent').trim() || 'Agent';
    var clientTrack = String(opts.clientTrack || (Solari.OnboardingSeeds && Solari.OnboardingSeeds.inferClientTrackForCandidate ? Solari.OnboardingSeeds.inferClientTrackForCandidate(c, req) : 'ipermit-general')).trim();
    var startDate = String(opts.startDate || signedPosition.startDate || c.trainingStartDate || '').trim();
    signedPosition.startDate = startDate;
    var rawChannels = Array.isArray(opts.rocketChatChannels)
      ? opts.rocketChatChannels
      : String(opts.rocketChatChannels || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    if (!rawChannels.length && Solari.OnboardingSeeds && Solari.OnboardingSeeds.getDefaultChannelsForTrack) {
      rawChannels = Solari.OnboardingSeeds.getDefaultChannelsForTrack(clientTrack);
    }
    var origin = getAiInterviewOrigin();
    var localTok = 'ob_' + generateSecureInviteToken();
    var localSessId = 'onb_' + nowMs().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    var localUrl = origin + '/onboarding.html?token=' + encodeURIComponent(localTok);
    var nowIso = new Date(nowMs()).toISOString();
    var actor = getActiveEmployee();

    function applyOnboardingToCandidate(rec) {
      var stNow = getState();
      var candRef = (stNow.candidates || []).find(function (item) { return item && item.id === candId; });
      if (!candRef) return;
      candRef.aiOnboarding = Object.assign({
        sessionId: localSessId,
        inviteToken: localTok,
        inviteUrl: localUrl,
        roleTrack: roleTrack,
        clientTrack: clientTrack,
        clientTrackName: clientTrack,
        startDate: startDate,
        signedPosition: signedPosition,
        rocketChatChannels: rawChannels,
        status: 'invited',
        completedCount: 0,
        invitedAt: nowIso,
        emailSent: false
      }, rec || {});
      if (startDate && !candRef.trainingStartDate) candRef.trainingStartDate = startDate;
      candRef.updatedAt = nowMs();
      markCandidateDirty(candRef);
      stNow.auditTrail = stNow.auditTrail || [];
      stNow.auditTrail.unshift({
        id: uid('aud'),
        employeeId: actor ? actor.id : '',
        action: 'AI Onboarding Link Generated',
        detail: candRef.name + ' (' + signedPosition.positionTitle + ' · ' + clientTrack + ') · Session ' + candRef.aiOnboarding.sessionId,
        actor: actor ? actor.name : 'HR Admin',
        at: nowMs()
      });
      save();
      notifyListeners();
      if (isCloudSyncEnabled()) pushStateToCloud();
    }

    if (isCloudSyncEnabled()) {
      return cloudFetchJson('/api/onboarding/sessions', 'POST', {
        candidateId: c.id,
        candidateName: c.name || '',
        candidateEmail: c.email || '',
        roleTrack: roleTrack,
        clientTrack: clientTrack,
        startDate: startDate,
        signedPosition: signedPosition,
        rocketChatChannels: rawChannels,
        origin: origin
      }).then(function (res) {
        if (res && res.ok && res.session) {
          applyOnboardingToCandidate({
            sessionId: res.session.id || localSessId,
            inviteToken: res.session.token || localTok,
            inviteUrl: res.session.inviteUrl || localUrl,
            roleTrack: res.session.roleTrack || roleTrack,
            clientTrack: res.session.clientTrack || clientTrack,
            clientTrackName: res.session.clientTrackName || clientTrack,
            startDate: res.session.startDate || startDate,
            signedPosition: res.session.signedPosition || signedPosition,
            rocketChatChannels: res.session.rocketChatChannels || rawChannels,
            status: res.session.status || 'invited',
            completedCount: Number(res.session.completedCount || 0),
            invitedAt: res.session.createdAt || nowIso
          });
          return { ok: true, aiOnboarding: c.aiOnboarding, session: res.session, source: 'cloud' };
        }
        applyOnboardingToCandidate({});
        return { ok: true, aiOnboarding: c.aiOnboarding, source: 'local-fallback', warning: (res && res.error) || '' };
      }).catch(function () {
        applyOnboardingToCandidate({});
        return { ok: true, aiOnboarding: c.aiOnboarding, source: 'local-fallback' };
      });
    }
    applyOnboardingToCandidate({});
    return Promise.resolve({ ok: true, aiOnboarding: c.aiOnboarding, source: 'local' });
  }

  function startCandidateOnboarding(candId, options) {
    var s = getState();
    var c = (s.candidates || []).find(function (item) { return item && item.id === candId; });
    if (!c) return Promise.resolve({ ok: false, error: 'Candidate not found.' });
    var req = (s.requisitions || []).find(function (r) { return r && r.id === c.reqId; }) || null;
    var signedPosition = buildSignedPositionSnapshot(c, req, options || {});
    c.stage = 'Onboarding';
    c.interviewStatus = 'Onboarding · Starting 4-Step Portal';
    c.updatedAt = nowMs();
    syncRequisitionOpenings(c.reqId);
    markCandidateDirty(c);
    notifyListeners();
    return createOnboardingSession(candId, Object.assign({}, options || {}, { signedPosition: signedPosition })).then(function (sessRes) {
      if (sessRes && sessRes.ok && c.email && isCloudSyncEnabled()) {
        return sendOnboardingInviteEmail(candId).then(function (emRes) {
          return Object.assign({}, sessRes, { emailSent: Boolean(emRes && emRes.emailSent), emailError: (emRes && emRes.error) || '' });
        });
      }
      return sessRes;
    });
  }

  function sendOnboardingInviteEmail(candId) {
    var s = getState();
    var c = (s.candidates || []).find(function (item) { return item && item.id === candId; });
    if (!c) return Promise.resolve({ ok: false, error: 'Candidate not found.' });
    if (!c.email) return Promise.resolve({ ok: false, error: 'Candidate does not have an email address on file.' });
    if (!c.aiOnboarding || !c.aiOnboarding.sessionId) return Promise.resolve({ ok: false, error: 'Generate an Onboarding Link first.' });
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, offline: true, error: 'Email dispatch requires hosted QA/Prod Worker login.' });
    return cloudFetchJson('/api/onboarding/sessions/' + encodeURIComponent(c.aiOnboarding.sessionId) + '/email-invite', 'POST', {}).then(function (res) {
      if (res && res.emailSent) {
        c.aiOnboarding.emailSent = true;
        c.aiOnboarding.emailSentAt = res.sentAt || new Date(nowMs()).toISOString();
        c.updatedAt = nowMs();
        markCandidateDirty(c);
        save();
        notifyListeners();
        if (isCloudSyncEnabled()) pushStateToCloud();
      }
      return res || { ok: false, emailSent: false, error: 'Email dispatch failed.' };
    }).catch(function (err) {
      return { ok: false, emailSent: false, error: (err && err.message) || 'Failed to email onboarding invite.' };
    });
  }

  function getOnboardingTemplates() {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, offline: true });
    return cloudFetchJson('/api/onboarding/templates', 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to load onboarding templates.' };
    });
  }

  function saveOnboardingTemplate(trackId, data) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, offline: true, error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/onboarding/templates/' + encodeURIComponent(String(trackId || 'base')), 'PUT', data || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to save onboarding template.' };
    });
  }

  function saveOnboardingSettings(settingsObj) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, offline: true, error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/onboarding/settings', 'PUT', settingsObj || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to save onboarding settings.' };
    });
  }

  function getOnboardingSessions() {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, offline: true, sessions: [] });
    return cloudFetchJson('/api/onboarding/sessions', 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to load onboarding sessions.' };
    });
  }

  function verifyOnboardingDoc(sessionId, payload) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, offline: true, error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/onboarding/sessions/' + encodeURIComponent(String(sessionId || '')) + '/verify-doc', 'POST', payload || {}).then(function (res) {
      if (res && res.ok && res.syncedEmployee && typeof fetchCloudState === 'function') fetchCloudState({ full: true });
      return res;
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to verify document.' };
    });
  }

  function reverifyOnboardingSession(sessionId, payload) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, offline: true, error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/onboarding/sessions/' + encodeURIComponent(String(sessionId || '')) + '/reverify', 'POST', payload || {}).then(function (res) {
      if (res && res.ok && (res.syncedEmployee || (payload && (payload.actionMode === 'sync_employee' || payload.actionMode === 'reopen'))) && typeof fetchCloudState === 'function') {
        fetchCloudState({ full: true });
      }
      return res;
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to re-verify requirements.' };
    });
  }

  function getSignedOnboardingDocUrl(r2Key) {
    if (!r2Key) return Promise.resolve({ ok: false, error: 'Missing document key.' });
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, offline: true, error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/onboarding/docs/sign?key=' + encodeURIComponent(String(r2Key)), 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to sign document link.' };
    });
  }

  function isEmployeeProfileIncomplete(emp) {
    if (!emp) return false;
    var st = String(emp.status || 'Active').trim().toLowerCase();
    if (st && st !== 'active') return false;
    var addrClean = String(emp.address || '').trim().toLowerCase();
    var hasFullAddress = Boolean(addrClean && addrClean !== 'iloilo' && addrClean !== 'iloilo, ph' && addrClean !== 'iloilo, philippines' && addrClean.length >= 12);
    var atts = Array.isArray(emp.requirementAttachments) ? emp.requirementAttachments : [];
    var hasGovId = atts.some(function (a) { return a && (/government id|valid id/i.test(String(a.category || '')) || /id_/i.test(String(a.r2Key || ''))); });
    var has2x2 = Boolean(emp.avatarUrl) || atts.some(function (a) { return a && (/2x2/i.test(String(a.category || '') + ' ' + String(a.r2Key || ''))); });
    var missing = [];
    if (!has2x2) missing.push('2x2 Photo / Avatar');
    if (!hasGovId) missing.push('Valid Gov ID');
    if (!String(emp.phone || emp.activePhone || '').trim()) missing.push('Phone');
    if (!hasFullAddress) missing.push('Complete Address');
    if (!String(emp.wiseAccount || '').trim()) missing.push('Wise Account');
    if (!String(emp.emergencyContact || '').trim()) missing.push('Emergency Contact');
    if (!String(emp.backupIspNote || '').trim()) missing.push('Backup ISP');
    if (!emp.policyAcknowledgedAt) missing.push('RA 10173 Policy Signature');
    return missing.length > 0 ? missing : false;
  }

  function requestEmployeeProfileUpdate(empId, options) {
    var opts = options || {};
    var s = getState();
    var emp = (s.employees || []).find(function (e) { return e && e.id === empId; });
    if (!emp) return Promise.resolve({ ok: false, error: 'Employee not found.' });
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, offline: true, error: 'Profile & Policy Update requires hosted QA/Prod Worker login.' });
    var origin = getAiInterviewOrigin();
    return cloudFetchJson('/api/onboarding/sessions/profile-update', 'POST', {
      employeeId: emp.id,
      sendEmail: opts.sendEmail !== false,
      forceNew: Boolean(opts.forceNew),
      origin: origin
    }).then(function (res) {
      if (res && res.ok && res.session) {
        var stNow = getState();
        var ref = (stNow.employees || []).find(function (e) { return e && e.id === empId; });
        if (ref) {
          ref.profileUpdateSessionId = res.session.id;
          ref.profileUpdateInviteUrl = res.session.inviteUrl || '';
          ref.profileUpdateStatus = res.session.status || 'invited';
          ref.profileUpdateSentAt = res.emailSent ? (res.sentAt || new Date(nowMs()).toISOString()) : (ref.profileUpdateSentAt || '');
          ref.updatedAt = nowMs();
          markFullSyncDirty();
          save();
          notifyListeners();
        }
      }
      return res;
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to create Profile & Policy Update link.' };
    });
  }

  function bulkRequestEmployeeProfileUpdates(options) {
    var opts = options || {};
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, offline: true, error: 'Bulk Profile & Policy Update requires hosted QA/Prod Worker login.' });
    var origin = getAiInterviewOrigin();
    return cloudFetchJson('/api/onboarding/sessions/profile-update/bulk', 'POST', {
      employeeIds: Array.isArray(opts.employeeIds) ? opts.employeeIds : [],
      incompleteOnly: opts.incompleteOnly !== false,
      sendEmail: Boolean(opts.sendEmail),
      origin: origin
    }).then(function (res) {
      if (res && res.ok && Array.isArray(res.results)) {
        var stNow = getState();
        res.results.forEach(function (item) {
          if (!item || !item.ok || !item.employeeId || !item.session) return;
          var ref = (stNow.employees || []).find(function (e) { return e && e.id === item.employeeId; });
          if (ref) {
            ref.profileUpdateSessionId = item.session.id;
            ref.profileUpdateInviteUrl = item.session.inviteUrl || '';
            ref.profileUpdateStatus = item.session.status || 'invited';
            if (item.emailSent) ref.profileUpdateSentAt = item.sentAt || new Date(nowMs()).toISOString();
            ref.updatedAt = nowMs();
          }
        });
        markFullSyncDirty();
        save();
        notifyListeners();
      }
      return res;
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Bulk Profile & Policy Update failed.' };
    });
  }

  function activateOnboardingSession(sessionId, opts) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, offline: true, error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/onboarding/sessions/' + encodeURIComponent(String(sessionId || '')) + '/activate', 'POST', opts || {}).then(function (res) {
      if (res && res.ok && typeof fetchCloudState === 'function') fetchCloudState({ full: true });
      return res;
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to activate new hire.' };
    });
  }

  function retryOnboardingRocketChat(sessionId) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, offline: true, error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/onboarding/sessions/' + encodeURIComponent(String(sessionId || '')) + '/retry-rocketchat', 'POST', {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to retry Rocket.Chat provisioning.' };
    });
  }

  function generateOnboardingTts(payload) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, offline: true, error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/onboarding/tts', 'POST', payload || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to generate Gemini TTS audio.' };
    });
  }

  function uploadOnboardingMedia(file, meta) {
    if (!file) return Promise.resolve({ ok: false, error: 'No media file selected.' });
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, offline: true, error: 'Cloud upload requires hosted QA/Prod Worker login.' });
    var apiBase = getApiBaseUrl();
    if (!apiBase) return Promise.resolve({ ok: false, error: 'Cloud API base URL is not configured.' });
    return getCloudAuthToken().then(function (tok) {
      var headers = {};
      if (tok && tok !== 'cf-access-cookie') headers.Authorization = 'Bearer ' + tok;
      var fd = new FormData();
      fd.append('file', file, file.name || 'media.mp3');
      if (meta && meta.slotKey) fd.append('slotKey', String(meta.slotKey));
      return fetch(apiBase.replace(/\/$/, '') + '/api/onboarding/media/upload-url', {
        method: 'POST',
        headers: headers,
        credentials: 'include',
        body: fd
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) {
          if (!r.ok) return { ok: false, error: (data && data.error) || ('HTTP ' + r.status) };
          return data;
        });
      });
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to upload onboarding media.' };
    });
  }

  function getAiInterviewTemplates() {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, offline: true, templates: [] });
    }
    return cloudFetchJson('/api/interviews/templates', 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to load interview templates.' };
    });
  }

  function saveAiInterviewTemplate(templateId, templateData) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, offline: true, error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/interviews/templates/' + encodeURIComponent(String(templateId || '')), 'PUT', templateData || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to save interview template.' };
    });
  }

  function getAiInterviewSessions() {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, offline: true, sessions: [] });
    }
    return cloudFetchJson('/api/interviews/sessions', 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to load interview sessions.' };
    });
  }

  function getAiInterviewSessionDetail(sessionId) {
    var sid = String(sessionId || '').trim();
    if (!sid) return Promise.resolve({ ok: false, error: 'Missing sessionId.' });
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, offline: true, error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/interviews/sessions/' + encodeURIComponent(sid), 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to load interview session details.' };
    });
  }

  function scoreAiInterviewSession(sessionId) {
    var sid = String(sessionId || '').trim();
    if (!sid) return Promise.resolve({ ok: false, error: 'Missing sessionId.' });
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, offline: true, error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/interviews/sessions/' + encodeURIComponent(sid) + '/score', 'POST', {}).then(function (res) {
      if (res && res.ok && res.session) {
        var s = getState();
        var candId = res.session.candidate_id || res.session.candidateId;
        var cand = (s.candidates || []).find(function (c) { return c && (c.id === candId || (c.aiInterview && c.aiInterview.sessionId === sid)); });
        if (cand) {
          cand.aiInterview = Object.assign({}, cand.aiInterview || { sessionId: sid }, {
            status: res.session.status || 'scored',
            overallScore: res.session.overall_score != null ? res.session.overall_score : null,
            recommendation: res.session.ai_recommendation || null,
            summary: res.session.ai_summary || '',
            salaryExtracted: res.session.salary_extracted || '',
            startDateExtracted: res.session.start_date_extracted || '',
            tabSwitchCount: Number(res.session.tab_switch_count || 0)
          });
          notifyListeners();
        }
      }
      return res;
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to run Gemini scoring.' };
    });
  }

  function saveAiInterviewDecision(sessionId, payload) {
    var sid = String(sessionId || '').trim();
    if (!sid) return Promise.resolve({ ok: false, error: 'Missing sessionId.' });
    var p = payload || {};
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, offline: true, error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/interviews/sessions/' + encodeURIComponent(sid) + '/decision', 'POST', {
      decision: p.decision || '',
      notes: p.notes !== undefined ? String(p.notes) : '',
      updateErpStage: p.updateErpStage !== false
    }).then(function (res) {
      if (res && res.ok && res.session) {
        var s = getState();
        var candId = res.session.candidate_id || res.session.candidateId;
        var cand = (s.candidates || []).find(function (c) { return c && (c.id === candId || (c.aiInterview && c.aiInterview.sessionId === sid)); });
        if (cand) {
          if (res.candidateStage) cand.stage = res.candidateStage;
          if (res.candidateNotes !== undefined) cand.recruitmentNotes = res.candidateNotes;
          cand.aiInterview = Object.assign({}, cand.aiInterview || { sessionId: sid }, {
            recruiterDecision: res.session.recruiter_decision || '',
            recruiterNotes: res.session.recruiter_notes || ''
          });
          notifyListeners();
        }
      }
      return res;
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to save recruiter decision.' };
    });
  }

  function uploadAiInterviewAsset(file, meta) {
    if (!file) return Promise.resolve({ ok: false, error: 'No video file selected.' });
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, offline: true, error: 'Cloud upload requires hosted QA/Prod Worker login.' });
    }
    var apiBase = getApiBaseUrl();
    if (!apiBase) return Promise.resolve({ ok: false, error: 'Cloud API base URL is not configured.' });
    return getCloudAuthToken().then(function (tok) {
      var headers = {};
      if (tok && tok !== 'cf-access-cookie') headers.Authorization = 'Bearer ' + tok;
      var fd = new FormData();
      fd.append('file', file, file.name || ((meta && meta.filename) || 'clip.mp4'));
      if (meta && meta.slotKey) fd.append('slotKey', String(meta.slotKey));
      if (meta && meta.level) fd.append('level', String(meta.level));
      if (meta && meta.filename) fd.append('filename', String(meta.filename));
      return fetch(apiBase.replace(/\/$/, '') + '/api/interviews/assets/upload', {
        method: 'POST',
        headers: headers,
        credentials: 'include',
        body: fd
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) {
          if (!r.ok) return { ok: false, error: (data && data.error) || ('HTTP ' + r.status) };
          return data;
        });
      });
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to upload avatar video.' };
    });
  }

  function fetchLiveAirtableFiCodebook(forceRefresh) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/airtable/fi-codebook' + (forceRefresh ? '?refresh=1' : ''), 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to load live Airtable Final Inspections Codebook.' };
    });
  }

  function fetchLiveAirtableBases(forceRefresh) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/airtable/bases' + (forceRefresh ? '?refresh=1' : ''), 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to load Airtable bases list.' };
    });
  }

  function fetchLiveAirtableTables(baseId) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/airtable/base-tables?baseId=' + encodeURIComponent(String(baseId || '')), 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to load Airtable base tables.' };
    });
  }

  function fetchLiveAirtableRecords(baseId, tableId, query) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    var qs = 'baseId=' + encodeURIComponent(String(baseId || '')) +
      '&tableId=' + encodeURIComponent(String(tableId || '')) +
      (query ? ('&q=' + encodeURIComponent(String(query))) : '');
    return cloudFetchJson('/api/airtable/table-records?' + qs, 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to load Airtable table records.' };
    });
  }

  function fetchLiveAirtableContractorSearch(code) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/airtable/contractor-search?code=' + encodeURIComponent(String(code || '')), 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to search Airtable contractor notes.' };
    });
  }

  function generateAiSitePlan(payload) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/ai/generate-site-plan', 'POST', payload || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to generate site plan with Gemini.' };
    });
  }

  var WISE_PH_BANKS = [
    { code: 'BDO', label: 'BDO Unibank' },
    { code: 'BPI', label: 'Bank of the Philippine Islands (BPI)' },
    { code: 'UBP', label: 'UnionBank of the Philippines' },
    { code: 'MBTC', label: 'Metrobank' },
    { code: 'LBP', label: 'LandBank' },
    { code: 'SECB', label: 'Security Bank' },
    { code: 'RCBC', label: 'RCBC' },
    { code: 'PNB', label: 'PNB' },
    { code: 'CBC', label: 'China Bank' },
    { code: 'EWB', label: 'EastWest Bank' },
    { code: 'GCASH', label: 'GCash (e-Wallet)' },
    { code: 'MAYA', label: 'Maya / PayMaya (e-Wallet)' },
    { code: 'SEABANK', label: 'SeaBank' },
    { code: 'GOTYME', label: 'GoTyme Bank' }
  ];

  function updateEmployeeWiseProfile(empId, patch) {
    var st = state;
    var emp = (st.employees || []).find(function (e) { return e && e.id === empId; });
    if (!emp) return null;
    var p = patch || {};
    if (p.wisePayoutMode !== undefined) emp.wisePayoutMode = String(p.wisePayoutMode || '').trim();
    if (p.wiseEmail !== undefined) emp.wiseEmail = String(p.wiseEmail || '').trim();
    if (p.wiseAccount !== undefined) emp.wiseAccount = String(p.wiseAccount || '').trim();
    if (p.wiseAccountHolder !== undefined) emp.wiseAccountHolder = String(p.wiseAccountHolder || '').trim();
    if (p.wiseTargetCurrency !== undefined) emp.wiseTargetCurrency = String(p.wiseTargetCurrency || 'PHP').toUpperCase() === 'USD' ? 'USD' : 'PHP';
    if (p.wiseBankCode !== undefined) emp.wiseBankCode = String(p.wiseBankCode || '').trim();
    if (p.wiseAccountNumber !== undefined) emp.wiseAccountNumber = String(p.wiseAccountNumber || '').trim();
    if (p.wiseRecipientId !== undefined) emp.wiseRecipientId = String(p.wiseRecipientId || '').trim();
    if (p.wiseRecipientStatus !== undefined) emp.wiseRecipientStatus = String(p.wiseRecipientStatus || '').trim();
    if (p.wiseVerifiedAt !== undefined) emp.wiseVerifiedAt = p.wiseVerifiedAt;
    if (p.wiseLastError !== undefined) emp.wiseLastError = String(p.wiseLastError || '').trim();
    markFullSyncDirty();
    notifyListeners();
    return emp;
  }

  function getWiseReadinessSummary(targetState) {
    var st = targetState || state;
    var activeEmps = (st.employees || []).filter(function (e) {
      return e && String(e.status || 'Active').toLowerCase() === 'active';
    });
    var emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    var verifiedCount = 0;
    var readyToSyncCount = 0;
    var missingCount = 0;
    var excludedCount = 0;
    var items = activeEmps.map(function (emp) {
      var mode = String(emp.wisePayoutMode || '').trim().toLowerCase();
      var wiseEmail = String(emp.wiseEmail || '').trim();
      var legacyAcct = String(emp.wiseAccount || '').trim();
      if (!wiseEmail && emailRe.test(legacyAcct)) wiseEmail = legacyAcct;
      var bankCode = String(emp.wiseBankCode || '').trim();
      var acctNum = String(emp.wiseAccountNumber || '').replace(/\D+/g, '');
      var rcptId = String(emp.wiseRecipientId || '').trim();
      var stKey = 'missing';
      var reason = 'No Wise email or PH bank/e-wallet details yet';
      if (mode === 'exclude' || emp.wiseRecipientStatus === 'excluded') {
        stKey = 'excluded';
        reason = 'Excluded from Wise payroll batch';
        excludedCount++;
      } else if (rcptId) {
        stKey = 'verified';
        reason = 'Recipient ID ' + rcptId;
        verifiedCount++;
      } else if (mode === 'ph_bank' && bankCode && acctNum.length >= 8) {
        stKey = 'ready_to_sync';
        reason = 'PH Bank ready to verify';
        readyToSyncCount++;
      } else if ((mode === 'wise_email' || !mode) && emailRe.test(wiseEmail)) {
        stKey = 'ready_to_sync';
        reason = 'Wise email ready to verify';
        readyToSyncCount++;
      } else if (legacyAcct && !emailRe.test(legacyAcct)) {
        stKey = 'missing';
        reason = 'Raw Wisetag (' + legacyAcct + ') — add email or PH bank';
        missingCount++;
      } else {
        missingCount++;
      }
      return {
        employeeId: emp.id,
        name: emp.name || emp.id,
        employeeCode: emp.employeeId || emp.id,
        status: stKey,
        reason: reason,
        wiseRecipientId: rcptId,
        wisePayoutMode: mode || (bankCode ? 'ph_bank' : 'wise_email'),
        wiseEmail: wiseEmail,
        wiseTargetCurrency: emp.wiseTargetCurrency || 'PHP',
        wiseBankCode: bankCode,
        wiseAccountNumber: emp.wiseAccountNumber || ''
      };
    });
    return {
      totalActive: activeEmps.length,
      verifiedCount: verifiedCount,
      readyToSyncCount: readyToSyncCount,
      missingCount: missingCount,
      excludedCount: excludedCount,
      items: items
    };
  }

  function fetchWiseRecipients() {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/payroll/wise/recipients', 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to fetch Wise recipients.' };
    });
  }

  var LEDGER_CORRECTION_FIELDS = {
    'invoicing': ['jobId', 'date', 'company', 'qbInvoiceNumber', 'status', 'reviewNote', 'notes'],
    'final-inspection': ['jobNumber', 'contractorCode', 'homeownerName', 'phoneNumber', 'address', 'preferredDate', 'permitNumber', 'ladder', 'disposition', 'notes'],
    'ars-outbound': ['jobNumber', 'homeowner', 'assignedCity', 'queueStatus', 'lastDisposition', 'scheduledDate', 'numberOfCalls', 'callNote'],
    'standard': ['caseNumber', 'municipality', 'status', 'notes']
  };

  function getLedgerRecordSnapshot(ledgerType, recordId) {
    var s = getState();
    var t = String(ledgerType || '').trim();
    var rec = null;
    var workflowId = '';
    var refLabel = String(recordId || '');
    if (t === 'invoicing') {
      rec = (s.invoicingTracker || []).find(function (r) { return r && r.id === recordId; }) || null;
      workflowId = 'ipermit-invoice';
      if (rec) refLabel = 'INV #' + (rec.jobId || rec.qbInvoiceNumber || rec.id);
    } else if (t === 'ars-outbound') {
      rec = (s.fiOutboundQueue || []).find(function (j) { return j && j.id === recordId; }) || null;
      workflowId = 'ipermit-final-inspection';
      if (rec) refLabel = 'ARS #' + (rec.jobNumber || rec.id);
    } else {
      rec = (s.workspaceLogs || []).find(function (l) { return l && l.id === recordId; }) || null;
      workflowId = rec ? (rec.workflowId || '') : (t === 'final-inspection' ? 'ipermit-final-inspection' : '');
      if (rec) {
        refLabel = (t === 'final-inspection' ? 'FI #' : '#') + (rec.jobNumber || rec.caseNumber || rec.id);
      }
    }
    if (!rec) return null;
    var allowed = LEDGER_CORRECTION_FIELDS[t] || LEDGER_CORRECTION_FIELDS['standard'];
    var fields = {};
    allowed.forEach(function (k) {
      if (k === 'numberOfCalls') fields[k] = Math.max(0, parseInt(rec[k], 10) || 0);
      else if (k === 'jobNumber' && t === 'final-inspection') fields[k] = String(rec.jobNumber || rec.caseNumber || '');
      else if (k === 'caseNumber' && t === 'standard') fields[k] = String(rec.caseNumber || rec.jobNumber || '');
      else if (k === 'disposition' && t === 'final-inspection') fields[k] = String(rec.disposition || rec.status || '');
      else if (k === 'status' && t === 'invoicing') fields[k] = (!rec.status || rec.status === 'Completed') ? 'Invoiced' : String(rec.status);
      else fields[k] = String(rec[k] == null ? '' : rec[k]);
    });
    return {
      record: rec,
      ledgerType: t,
      workflowId: workflowId,
      refLabel: refLabel,
      fields: fields
    };
  }

  function applyLedgerCorrection(ledgerType, recordId, patch, reason, opts) {
    if (!isQaOrSupervisorOrUp()) {
      return { ok: false, error: 'Only Supervisor, QA, or above can edit ledger entries directly.' };
    }
    var cleanReason = String(reason || '').trim();
    if (cleanReason.length < 3) {
      return { ok: false, error: 'Please provide a short reason for this correction (at least 3 characters).' };
    }
    var snap = getLedgerRecordSnapshot(ledgerType, recordId);
    if (!snap || !snap.record) {
      return { ok: false, error: 'Ledger record not found.' };
    }
    var s = getState();
    var rec = snap.record;
    var t = snap.ledgerType;
    var allowed = LEDGER_CORRECTION_FIELDS[t] || LEDGER_CORRECTION_FIELDS['standard'];
    var pt = patch || {};
    var changes = [];

    allowed.forEach(function (k) {
      if (pt[k] === undefined) return;
      var beforeVal = snap.fields[k];
      var afterVal = k === 'numberOfCalls'
        ? Math.max(0, parseInt(pt[k], 10) || 0)
        : String(pt[k] == null ? '' : pt[k]).trim();
      if (t === 'invoicing' && k === 'status' && afterVal === 'Completed') afterVal = 'Invoiced';
      if (String(beforeVal) !== String(afterVal)) {
        changes.push({ field: k, from: beforeVal, to: afterVal });
        rec[k] = afterVal;
        if (t === 'final-inspection' && k === 'jobNumber') rec.caseNumber = afterVal;
        if (t === 'standard' && k === 'caseNumber') rec.jobNumber = afterVal;
        if (t === 'final-inspection' && k === 'disposition') rec.status = afterVal;
      }
    });

    if (!changes.length) {
      return { ok: false, error: 'No field changes detected.' };
    }

    var actor = getActiveEmployee();
    var actorRoles = getEffectiveRoles();
    var now = nowMs();
    rec.updatedAt = now;
    if (!Array.isArray(rec.correctionHistory)) rec.correctionHistory = [];
    rec.correctionHistory.unshift({
      id: uid('lch'),
      at: now,
      byId: actor ? actor.id : '',
      byName: actor ? actor.name : 'Supervisor/QA',
      byRole: actorRoles.join(', ') || (actor && actor.role) || 'QA',
      reason: cleanReason,
      requestId: (opts && opts.requestId) || '',
      changes: changes
    });
    if (rec.correctionHistory.length > 30) rec.correctionHistory = rec.correctionHistory.slice(0, 30);

    if (t === 'invoicing') {
      dirtyInvoicingIds[rec.id] = now;
    } else if (t === 'ars-outbound') {
      markFiOutboundDirty(rec);
    } else {
      dirtyWorkspaceLogIds[rec.id] = now;
    }

    s.auditTrail = Array.isArray(s.auditTrail) ? s.auditTrail : [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: actor ? actor.id : '',
      action: 'Ledger Correction Applied',
      detail: snap.refLabel + ' (' + t + '): ' + changes.map(function (c) { return c.field + ' "' + c.from + '" → "' + c.to + '"'; }).join('; ') + ' · Reason: ' + cleanReason,
      actor: (actor && actor.name) || 'Supervisor/QA',
      at: now
    });
    if (s.auditTrail.length > 250) s.auditTrail = s.auditTrail.slice(0, 250);
    markFullSyncDirty();
    emitAction('applyLedgerCorrection', snap.refLabel + ' (' + changes.length + ' field(s))');
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, record: rec, changes: changes };
  }

  function submitLedgerCorrectionRequest(payload) {
    var pt = payload || {};
    var t = String(pt.ledgerType || '').trim();
    var recId = String(pt.recordId || '').trim();
    var cleanReason = String(pt.reason || '').trim();
    if (!t || !recId) return { ok: false, error: 'Missing ledger record reference.' };
    if (cleanReason.length < 3) {
      return { ok: false, error: 'Please explain why this correction is needed (at least 3 characters).' };
    }
    var snap = getLedgerRecordSnapshot(t, recId);
    if (!snap || !snap.record) {
      return { ok: false, error: 'Ledger record not found.' };
    }
    var allowed = LEDGER_CORRECTION_FIELDS[t] || LEDGER_CORRECTION_FIELDS['standard'];
    var proposedRaw = pt.proposedChanges || {};
    var proposed = {};
    var changedCount = 0;
    allowed.forEach(function (k) {
      if (proposedRaw[k] === undefined) return;
      var beforeVal = snap.fields[k];
      var afterVal = k === 'numberOfCalls'
        ? Math.max(0, parseInt(proposedRaw[k], 10) || 0)
        : String(proposedRaw[k] == null ? '' : proposedRaw[k]).trim();
      if (t === 'invoicing' && k === 'status' && afterVal === 'Completed') afterVal = 'Invoiced';
      if (String(beforeVal) !== String(afterVal)) {
        proposed[k] = afterVal;
        changedCount++;
      }
    });
    if (!changedCount) {
      return { ok: false, error: 'Please change at least one field to submit a correction request.' };
    }

    var s = getState();
    s.ledgerCorrectionRequests = Array.isArray(s.ledgerCorrectionRequests) ? s.ledgerCorrectionRequests : [];
    var actor = getActiveEmployee();
    var actorId = actor ? actor.id : '';
    var actorName = actor ? actor.name : 'Agent';
    var now = nowMs();

    var existing = s.ledgerCorrectionRequests.find(function (r) {
      return r && r.status === 'Pending' && r.ledgerType === t && r.recordId === recId && r.requestedById === actorId;
    });
    var reqObj;
    if (existing) {
      existing.proposedChanges = proposed;
      existing.currentSnapshot = snap.fields;
      existing.reason = cleanReason;
      existing.updatedAt = now;
      reqObj = existing;
    } else {
      reqObj = {
        id: uid('lcr'),
        ledgerType: t,
        recordId: recId,
        workflowId: snap.workflowId,
        refLabel: snap.refLabel,
        status: 'Pending',
        requestedById: actorId,
        requestedByName: actorName,
        requestedAt: now,
        updatedAt: now,
        currentSnapshot: snap.fields,
        proposedChanges: proposed,
        reason: cleanReason,
        reviewedById: '',
        reviewedByName: '',
        reviewedAt: 0,
        reviewNote: ''
      };
      s.ledgerCorrectionRequests.unshift(reqObj);
    }

    s.notifications = Array.isArray(s.notifications) ? s.notifications : [];
    s.notifications.unshift({
      id: uid('notif'),
      type: 'ledger_correction_request',
      title: 'Ledger Correction Requested · ' + snap.refLabel,
      message: actorName + ': ' + cleanReason + ' (' + changedCount + ' field(s))',
      at: now,
      read: false,
      channel: 'Operations Hub'
    });
    s.auditTrail = Array.isArray(s.auditTrail) ? s.auditTrail : [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: actorId,
      action: 'Ledger Correction Requested',
      detail: snap.refLabel + ' (' + t + '): ' + Object.keys(proposed).map(function (k) { return k + ' → "' + proposed[k] + '"'; }).join('; ') + ' · Reason: ' + cleanReason,
      actor: actorName,
      at: now
    });
    markFullSyncDirty();
    emitAction('submitLedgerCorrectionRequest', snap.refLabel);
    notifyListeners();
    if (isCloudSyncEnabled()) {
      var reqIdNotify = reqObj.id;
      pushStateToCloud();
      setTimeout(function () { notifyLedgerCorrectionRocketChat(reqIdNotify); }, 1800);
    }
    return { ok: true, request: reqObj, updatedExisting: Boolean(existing) };
  }


  var _rcTelemetryTimer = null;
  function recordRingCentralTelemetry(patch) {
    var s = getState();
    var emp = getActiveEmployee();
    if (!emp || !emp.id) return { ok: false, error: 'No active employee' };
    s.rcTelemetry = (s.rcTelemetry && typeof s.rcTelemetry === 'object' && !Array.isArray(s.rcTelemetry)) ? s.rcTelemetry : {};
    var prev = (s.rcTelemetry[emp.id] && typeof s.rcTelemetry[emp.id] === 'object') ? s.rcTelemetry[emp.id] : {};
    var p = patch || {};
    var nextCalls = Array.isArray(prev.recentCalls) ? prev.recentCalls.slice() : [];
    if (p.lastCall && p.lastCall.id && !nextCalls.some(function (c) { return c && c.id === p.lastCall.id; })) {
      nextCalls.unshift(p.lastCall);
      if (nextCalls.length > 25) nextCalls.length = 25;
    }
    s.rcTelemetry[emp.id] = {
      employeeId: emp.id,
      connected: Boolean(p.connected !== undefined ? p.connected : prev.connected),
      onCall: Boolean(p.onCall !== undefined ? p.onCall : prev.onCall),
      status: String(p.status != null ? p.status : (prev.status || 'Signed Out')).slice(0, 40),
      loginNumber: String(p.loginNumber != null ? p.loginNumber : (prev.loginNumber || '')).slice(0, 40),
      activeNumber: String(p.activeNumber != null ? p.activeNumber : (prev.activeNumber || '')).slice(0, 40),
      direction: String(p.direction != null ? p.direction : (prev.direction || '')).slice(0, 20),
      callStartedAt: Number(p.callStartedAt != null ? p.callStartedAt : (prev.callStartedAt || 0)),
      lastEventAt: Number(p.lastEventAt || nowMs()),
      updatedAt: nowMs(),
      recentCalls: nextCalls
    };
    markFullSyncDirty();
    if (isCloudSyncEnabled()) {
      clearTimeout(_rcTelemetryTimer);
      _rcTelemetryTimer = setTimeout(function () {
        if (isCloudSyncEnabled()) pushStateToCloud();
      }, 2500);
    }
    return { ok: true, telemetry: s.rcTelemetry[emp.id] };
  }

  function getRingCentralTelemetry(empId) {
    var s = getState();
    var map = (s.rcTelemetry && typeof s.rcTelemetry === 'object') ? s.rcTelemetry : {};
    return map[empId] || null;
  }

  function setRingCentralConfig(patch) {
    if (!isExecutiveOrUp()) {
      return { ok: false, error: 'Executive or Admin role required to update RingCentral configuration.' };
    }
    var s = getState();
    s.integrations = s.integrations || {};
    var prev = (s.integrations.ringCentral && typeof s.integrations.ringCentral === 'object') ? s.integrations.ringCentral : {};
    var p = patch || {};
    s.integrations.ringCentral = {
      enabled: p.enabled !== undefined ? Boolean(p.enabled) : (prev.enabled !== false),
      autoActivateOnOpsHub: p.autoActivateOnOpsHub !== undefined ? Boolean(p.autoActivateOnOpsHub) : (prev.autoActivateOnOpsHub !== false),
      clientId: p.clientId !== undefined ? String(p.clientId || '').trim().slice(0, 160) : String(prev.clientId || ''),
      updatedAt: new Date().toISOString()
    };
    markFullSyncDirty();
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, config: s.integrations.ringCentral };
  }

  function isSolariDummyEmp(e) {
    if (!e) return true;
    if (e.isDummy === true) return true;
    var id = String(e.id || '').trim().toLowerCase();
    var code = String(e.employeeId || '').trim().toLowerCase();
    var em = String(e.email || '').trim().toLowerCase();
    var nm = String(e.name || '').trim().toLowerCase();
    return (
      id === 'emp-mxe10j4y-9mrz' ||
      id === 'emp-jaypee' ||
      code === 'emp-2026-0002' ||
      em === 'zapantajp@gmail.com' ||
      em === 'zapanta.jaypee@gmail.com' ||
      nm === 'solari staffing' ||
      nm === 'jaypee zapanta'
    );
  }

  function isSolariForcedInternalEmp(e) {
    if (!e) return false;
    var id = String(e.id || '').trim().toLowerCase();
    var em = String(e.email || '').trim().toLowerCase();
    return id === 'emp-mx6tfyfp-pcun' || em === 'jmansueto@solaristaffing.com';
  }

  function normalizeClientFilterLabel(raw, emp) {
    if (emp && isSolariForcedInternalEmp(emp)) return 'Solari Staffing';
    var c = String(raw || '').trim();
    if (!c || /^all$/i.test(c) || /^solari$/i.test(c) || /solari staffing/i.test(c) || /solari management/i.test(c)) {
      return 'Solari Staffing';
    }
    return c;
  }

  function isClientWorkflowIdGeneric(wfId) {
    var id = String(wfId || '').trim().toLowerCase();
    return Boolean(id && id.indexOf('solari-mgmt-') !== 0 && id.indexOf('solari-') !== 0);
  }

  function getSolariRoleBucketForEmp(emp) {
    var roles = (emp && Array.isArray(emp.roles) ? emp.roles : [emp && emp.role]).map(function (r) { return String(r || '').toLowerCase(); });
    var title = String((emp && emp.role) || '').toLowerCase();
    if (roles.some(function (r) { return /ceo|executive|admin/.test(r); }) || /ceo|executive/.test(title)) {
      return { key: 'solari-role:executive', label: 'Solari · Executive' };
    }
    if (roles.some(function (r) { return /manager|hr|finance/.test(r); }) || /manager|hr|payroll/.test(title)) {
      return { key: 'solari-role:manager', label: 'Solari · Manager' };
    }
    return { key: 'solari-role:supervisor', label: 'Solari · Supervisor' };
  }

  function getCascadingFilterOptions(state, opts) {
    var o = opts || {};
    var st = state || getState();
    var allProjs = Array.isArray(o.projects)
      ? o.projects.slice()
      : (getAllProjects ? getAllProjects() : ((Solari.Data && Solari.Data.PROJECTS) || [])).concat(
          getSolariManagementWorkflows ? getSolariManagementWorkflows() : []
        );
    var projById = {};
    allProjs.forEach(function (p) { if (p && p.id) projById[p.id] = p; });

    var baseEmps = (Array.isArray(o.employees) ? o.employees : (st.employees || [])).filter(function (e) {
      if (!e || isSolariDummyEmp(e)) return false;
      if (o.activeOnly) {
        var es = String(e.status || 'Active').trim().toLowerCase();
        if (es !== 'active' && es !== 'training' && es !== 'probationary') return false;
      }
      return true;
    });

    var clientsMap = {};
    baseEmps.forEach(function (e) {
      var c = normalizeClientFilterLabel(e.assignedClient, e);
      if (c) clientsMap[c] = true;
    });
    if (o.includeProjectsWithoutEmps !== false) {
      allProjs.forEach(function (p) {
        if (p && p.client) {
          var pc = normalizeClientFilterLabel(p.client);
          if (pc) clientsMap[pc] = true;
        }
      });
    }
    var clients = Object.keys(clientsMap).sort();

    var resolvedClient = (o.client && o.client !== 'All' && clientsMap[o.client]) ? o.client : (o.client && o.client !== 'All' ? normalizeClientFilterLabel(o.client) : 'All');
    if (resolvedClient !== 'All' && !clientsMap[resolvedClient]) resolvedClient = 'All';

    var empMatchesClient = function (e, clientName) {
      if (!clientName || clientName === 'All') return true;
      if (isSolariForcedInternalEmp(e)) return clientName === 'Solari Staffing';
      var ec = normalizeClientFilterLabel(e.assignedClient, e);
      if (ec === clientName) return true;
      if (clientName === 'Solari Staffing') {
        var rawC = String(e.assignedClient || '').trim().toLowerCase();
        return rawC === 'solari staffing' || rawC === 'solari management' || rawC === 'solari' || rawC === 'all';
      }
      var wfs = Array.isArray(e.assignedWorkflows) ? e.assignedWorkflows : [];
      var allocWfs = Array.isArray(e.allocations) ? e.allocations.map(function (a) { return a && a.projectId; }) : [];
      return wfs.concat(allocWfs).some(function (wfId) {
        var p = projById[wfId];
        return p && normalizeClientFilterLabel(p.client) === clientName;
      });
    };

    var clientEmps = resolvedClient === 'All' ? baseEmps : baseEmps.filter(function (e) { return empMatchesClient(e, resolvedClient); });

    var wfMap = {};
    var addWf = function (id, label, clientName) {
      if (!id || wfMap[id]) return;
      wfMap[id] = { id: id, label: label || id, client: clientName || '' };
    };
    if (resolvedClient === 'Solari Staffing' && o.includeSolariRoles) {
      clientEmps.forEach(function (e) {
        var b = getSolariRoleBucketForEmp(e);
        addWf(b.key, b.label, 'Solari Staffing');
      });
    } else {
      allProjs.forEach(function (p) {
        if (!p || !p.id) return;
        var pClient = normalizeClientFilterLabel(p.client);
        if (resolvedClient !== 'All' && pClient !== resolvedClient) return;
        if (o.clientWorkflowsOnly && !isClientWorkflowIdGeneric(p.id)) return;
        if (o.includeSolariRoles && resolvedClient === 'All' && !isClientWorkflowIdGeneric(p.id)) return;
        addWf(p.id, (resolvedClient === 'All' ? (pClient + ' · ') : '') + (p.name || p.id), pClient);
      });
      clientEmps.forEach(function (e) {
        if (o.includeSolariRoles && normalizeClientFilterLabel(e.assignedClient, e) === 'Solari Staffing') {
          var sb = getSolariRoleBucketForEmp(e);
          addWf(sb.key, sb.label, 'Solari Staffing');
          if (isSolariForcedInternalEmp(e)) return;
        }
        var eWfs = (Array.isArray(e.assignedWorkflows) ? e.assignedWorkflows : []).concat(
          Array.isArray(e.allocations) ? e.allocations.map(function (a) { return a && a.projectId; }) : []
        );
        eWfs.forEach(function (wfId) {
          if (!wfId) return;
          if (o.clientWorkflowsOnly && !isClientWorkflowIdGeneric(wfId)) return;
          var p = projById[wfId];
          if (p) {
            var pc = normalizeClientFilterLabel(p.client);
            if (resolvedClient !== 'All' && pc !== resolvedClient) return;
            if (o.includeSolariRoles && resolvedClient === 'All' && !isClientWorkflowIdGeneric(wfId)) return;
            addWf(p.id, (resolvedClient === 'All' ? (pc + ' · ') : '') + (p.name || p.id), pc);
          } else if (resolvedClient === 'All') {
            addWf(wfId, wfId, '');
          }
        });
      });
    }

    var workflows = Object.keys(wfMap).map(function (k) { return wfMap[k]; }).sort(function (a, b) {
      return String(a.label || '').localeCompare(String(b.label || ''));
    });

    var resolvedWorkflow = (o.workflow && o.workflow !== 'All' && wfMap[o.workflow]) ? o.workflow : 'All';

    var employees = resolvedWorkflow === 'All'
      ? clientEmps.slice()
      : clientEmps.filter(function (e) {
          if (resolvedWorkflow.indexOf('solari-role:') === 0) {
            return normalizeClientFilterLabel(e.assignedClient, e) === 'Solari Staffing' && getSolariRoleBucketForEmp(e).key === resolvedWorkflow;
          }
          var eWfs = (Array.isArray(e.assignedWorkflows) ? e.assignedWorkflows : []).concat(
            Array.isArray(e.allocations) ? e.allocations.map(function (a) { return a && a.projectId; }) : []
          );
          if (eWfs.indexOf(resolvedWorkflow) !== -1) return true;
          if (o.matchShiftWorkflows && Array.isArray(st.shifts)) {
            return st.shifts.some(function (sh) {
              return sh && sh.employeeId === e.id && (sh.segments || []).some(function (sg) { return sg && sg.projectId === resolvedWorkflow; });
            });
          }
          return false;
        });

    employees.sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || '')); });
    var resolvedEmployee = (o.employee && o.employee !== 'All' && employees.some(function (e) { return e.id === o.employee; })) ? o.employee : 'All';

    return {
      clients: clients,
      workflows: workflows,
      employees: employees,
      resolvedClient: resolvedClient,
      resolvedWorkflow: resolvedWorkflow,
      resolvedEmployee: resolvedEmployee
    };
  }

  function notifyLedgerCorrectionRocketChat(requestId) {
    if (!isCloudSyncEnabled() || !requestId) return Promise.resolve({ ok: false });
    return cloudFetchJson('/api/ledger-corrections/notify', 'POST', { requestId: String(requestId) }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Rocket.Chat notify failed' };
    });
  }

  function resolveLedgerCorrectionRequest(reqId, decision, reviewNote, overridePatch) {
    if (!isQaOrSupervisorOrUp()) {
      return { ok: false, error: 'Only Supervisor, QA, or above can approve or reject correction requests.' };
    }
    var s = getState();
    var req = (s.ledgerCorrectionRequests || []).find(function (r) { return r && r.id === reqId; });
    if (!req) return { ok: false, error: 'Correction request not found.' };
    if (req.status !== 'Pending') return { ok: false, error: 'This request has already been ' + req.status.toLowerCase() + '.' };
    var cleanDecision = decision === 'Approved' ? 'Approved' : 'Rejected';
    var cleanNote = String(reviewNote || '').trim();

    if (cleanDecision === 'Approved') {
      var patchToApply = overridePatch || req.proposedChanges || {};
      var combinedReason = (req.reason || 'Agent correction request') + (cleanNote ? (' · Reviewer: ' + cleanNote) : '');
      var applyRes = applyLedgerCorrection(req.ledgerType, req.recordId, patchToApply, combinedReason, { requestId: req.id });
      if (!applyRes || !applyRes.ok) return applyRes || { ok: false, error: 'Failed to apply approved correction.' };
    }

    var actor = getActiveEmployee();
    var now = nowMs();
    req.status = cleanDecision;
    req.reviewedById = actor ? actor.id : '';
    req.reviewedByName = actor ? actor.name : 'Supervisor/QA';
    req.reviewedAt = now;
    req.reviewNote = cleanNote;
    req.updatedAt = now;

    s.notifications = Array.isArray(s.notifications) ? s.notifications : [];
    s.notifications.unshift({
      id: uid('notif'),
      type: 'ledger_correction_' + cleanDecision.toLowerCase(),
      employeeId: req.requestedById || '',
      title: 'Ledger Correction ' + cleanDecision + ' · ' + (req.refLabel || req.recordId),
      message: ((actor && actor.name) || 'Supervisor/QA') + (cleanNote ? (': ' + cleanNote) : ''),
      at: now,
      read: false,
      channel: 'Operations Hub'
    });

    if (cleanDecision === 'Rejected') {
      s.auditTrail = Array.isArray(s.auditTrail) ? s.auditTrail : [];
      s.auditTrail.unshift({
        id: uid('aud'),
        employeeId: actor ? actor.id : '',
        action: 'Ledger Correction Rejected',
        detail: (req.refLabel || req.recordId) + ' (' + req.ledgerType + ') requested by ' + (req.requestedByName || 'Agent') + (cleanNote ? (' · Note: ' + cleanNote) : ''),
        actor: (actor && actor.name) || 'Supervisor/QA',
        at: now
      });
    }

    markFullSyncDirty();
    emitAction('resolveLedgerCorrectionRequest', (req.refLabel || req.id) + ' → ' + cleanDecision);
    notifyListeners();
    if (isCloudSyncEnabled()) pushStateToCloud();
    return { ok: true, request: req };
  }

  function syncWiseRecipients(payload) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/payroll/wise/recipients/sync', 'POST', payload || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to sync Wise recipients.' };
    });
  }

  function getWisePayrollStatus() {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/payroll/wise/status', 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to load Wise status.' };
    });
  }

  function previewWisePayrollBatch(payload) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/payroll/wise/batch/preview', 'POST', payload || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to preview Wise payroll batch.' };
    });
  }

  function executeWisePayrollBatch(payload) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/payroll/wise/batch/execute', 'POST', payload || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to execute Wise payroll batch.' };
    });
  }

  function getWisePayrollBatches() {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, batches: [], paidMap: {}, error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/payroll/wise/batches', 'GET').catch(function (err) {
      return { ok: false, batches: [], paidMap: {}, error: (err && err.message) || 'Failed to fetch Wise batches.' };
    });
  }


  function scanFiGuidebookWithAi(payload) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', usedGemini: false, alerts: [] });
    }
    return cloudFetchJson('/api/ai/fi-guidebook-scan', 'POST', payload || {}).catch(function (err) {
      return { ok: false, usedGemini: false, alerts: [], error: (err && err.message) || 'AI guidebook scan unavailable.' };
    });
  }

  function triggerAntigravityManualFix(alertPayload) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/system/manual-fix', 'POST', alertPayload || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to dispatch Antigravity manual fix.' };
    });
  }

  function getAntigravityManualFixJobs() {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', jobs: [], bridgeOnline: false });
    }
    return cloudFetchJson('/api/system/manual-fix/jobs', 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to fetch Antigravity fix jobs.', jobs: [], bridgeOnline: false };
    });
  }

  function updateAntigravityManualFixStatus(payload) {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/system/manual-fix/status', 'POST', payload || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to update Antigravity fix status.' };
    });
  }

  function archiveFixedSentinelAlerts() {
    if (!isCloudSyncEnabled()) {
      return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    }
    return cloudFetchJson('/api/system/archive-fixed-alerts', 'POST', {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to archive fixed alerts.' };
    });
  }

  function getSecurityPosture() {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/system/security-posture', 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to load security posture.' };
    });
  }

  function saveSecurityHardening(flags) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/system/security-hardening', 'PUT', flags || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to save hardening settings.' };
    });
  }

  function triggerAntigravityHardening(payload) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/system/hardening/trigger-antigravity', 'POST', payload || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to trigger Antigravity hardening.' };
    });
  }

  function getScheduledProdPush() {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/system/scheduled-push', 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to load scheduled push status.' };
    });
  }

  function scheduleProdPush(payload) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/system/scheduled-push', 'POST', payload || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to schedule production push.' };
    });
  }

  function cancelScheduledProdPush() {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/system/scheduled-push/cancel', 'POST', {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to cancel scheduled push.' };
    });
  }

  function rollbackProdPush() {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/system/scheduled-push/rollback', 'POST', {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to rollback production release.' };
    });
  }

  function getReleaseKanban(opts) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    var qs = (opts && opts.force) ? '?force=1' : '';
    return cloudFetchJson('/api/system/release-kanban' + qs, 'GET').catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to load release kanban.' };
    });
  }

  function syncReleaseKanban(opts) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/system/release-kanban/sync', 'POST', {
      force: true,
      restoreDismissed: Boolean(opts && opts.restoreDismissed)
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to sync release kanban.' };
    });
  }

  function saveReleaseKanbanCard(card) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/system/release-kanban/card', 'POST', card || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to save kanban card.' };
    });
  }

  function deleteReleaseKanbanCard(cardId) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/system/release-kanban/delete', 'POST', { id: cardId || '' }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to delete kanban card.' };
    });
  }

  function scheduleQaRolloutPush(payload) {
    if (!isCloudSyncEnabled()) return Promise.resolve({ ok: false, reason: 'disabled', error: 'Cloud sync is not active.' });
    return cloudFetchJson('/api/system/release-kanban/schedule-qa', 'POST', payload || {}).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Failed to schedule QA rollout push.' };
    });
  }

  var lastExecLogStamp = {};
  var execSessionOptOutMap = {};

  function isExecutiveOptOutEligible(emp) {
    var target = emp || getActiveEmployee();
    if (!target) return false;
    var s = getState();
    var roles = (s.rolePreview && getActiveEmployee() && target.id === getActiveEmployee().id)
      ? [s.rolePreview]
      : (Array.isArray(target.roles) && target.roles.length ? target.roles : [target.role]);
    return roles.some(function (r) {
      return r === 'Executive' || r === 'CEO';
    });
  }

  function isExecutiveClockInOptedOut(empId) {
    var targetId = empId || (getActiveEmployee() && getActiveEmployee().id) || '';
    if (!targetId) return false;
    if (execSessionOptOutMap[targetId]) return true;
    try {
      return Boolean(global.localStorage && global.localStorage.getItem('solari_exec_skip_clockin_' + targetId) === 'true');
    } catch (e) {
      return false;
    }
  }

  function setExecutiveClockInOptOut(optOut, persist) {
    var active = getActiveEmployee();
    if (!active) return false;
    execSessionOptOutMap[active.id] = Boolean(optOut);
    if (persist) {
      try {
        if (global.localStorage) {
          global.localStorage.setItem('solari_exec_skip_clockin_' + active.id, optOut ? 'true' : 'false');
        }
      } catch (e) {}
    } else if (!optOut) {
      try {
        if (global.localStorage) {
          global.localStorage.removeItem('solari_exec_skip_clockin_' + active.id);
        }
      } catch (e) {}
    }
    return Boolean(optOut);
  }

  function logExecutiveActivity(action, detail) {
    var s = getState();
    var active = getActiveEmployee();
    if (!active) return null;
    var cleanAct = String(action || 'App Usage').trim();
    var cleanDet = String(detail || '').trim();
    var dedupeKey = active.id + '::' + cleanAct + '::' + cleanDet;
    var ts = nowMs();
    if (lastExecLogStamp[dedupeKey] && (ts - lastExecLogStamp[dedupeKey]) < 15000) {
      return null;
    }
    lastExecLogStamp[dedupeKey] = ts;
    var entry = {
      id: uid('exlog'),
      employeeId: active.id,
      employeeName: active.name,
      role: getPrimaryEffectiveRole(),
      action: cleanAct,
      detail: cleanDet,
      view: (Solari.UI && typeof Solari.UI.getView === 'function') ? Solari.UI.getView() : '',
      at: ts
    };
    s.executiveActivityLogs = s.executiveActivityLogs || [];
    s.executiveActivityLogs.unshift(entry);
    if (s.executiveActivityLogs.length > 300) s.executiveActivityLogs.length = 300;
    s.auditTrail = s.auditTrail || [];
    s.auditTrail.unshift({
      id: uid('aud'),
      employeeId: active.id,
      action: 'Executive Usage: ' + cleanAct,
      detail: cleanDet || ('Viewed ' + (entry.view || 'ERP')),
      actor: active.name + ' (' + entry.role + ')',
      at: ts
    });
    if (s.auditTrail.length > 250) s.auditTrail.length = 250;
    save();
    if (isCloudSyncEnabled()) scheduleCloudPush();
    return entry;
  }

  Solari.Store = {
    load: load,
    getScheduledAutoClockOutMs: getScheduledAutoClockOutMs,
    getAllHolidaysMap: getAllHolidaysMap,
    getHolidayForDate: getHolidayForDate,
    addCustomHoliday: addCustomHoliday,
    deleteCustomHoliday: deleteCustomHoliday,
    isExecutiveOptOutEligible: isExecutiveOptOutEligible,
    isExecutiveClockInOptedOut: isExecutiveClockInOptedOut,
    setExecutiveClockInOptOut: setExecutiveClockInOptOut,
    logExecutiveActivity: logExecutiveActivity,
    save: save,
    subscribe: subscribe,
    onAction: onAction,
    replaceState: replaceState,
    getState: getState,
    getClients: getClients,
    getClientTools: getClientTools,
    addClientTool: addClientTool,
    updateClientTool: updateClientTool,
    deleteClientTool: deleteClientTool,
    saveCustomSop: saveCustomSop,
    deleteCustomSop: deleteCustomSop,
    saveTrainingResource: saveTrainingResource,
    deleteTrainingResource: deleteTrainingResource,
    uploadBlobFile: uploadBlobFile,
    openBlobAttachment: openBlobAttachment,
    buildDeltaCloudStateForTest: buildDeltaCloudState,
    markFullSyncDirty: markFullSyncDirty,
    addClient: addClient,
    updateClient: updateClient,
    getAllProjects: getAllProjects,
    getProjectById: getProjectById,
    getSolariManagementWorkflows: getSolariManagementWorkflows,
    getEffectiveWorkflowRate: getEffectiveWorkflowRate,
    updateWorkflow: updateWorkflow,
    deleteWorkflow: deleteWorkflow,
    getWorkflowsForClient: getWorkflowsForClient,
    getAssignedWorkflowsForEmployee: getAssignedWorkflowsForEmployee,
    addCustomWorkflow: addCustomWorkflow,
    getActiveEmployee: getActiveEmployee,
    getCeoEmployee: getCeoEmployee,
    getAuthenticatedEmployee: getAuthenticatedEmployee,
    isImpersonating: isImpersonating,
    stopImpersonating: stopImpersonating,
    getOpenShift: getOpenShift,
    setActiveEmployee: setActiveEmployee,
    setTimezone: setTimezone,
    setWorkspaceRole: setWorkspaceRole,
    setRolePreview: setRolePreview,
    getActualRoles: getActualRoles,
    canSwitchAccess: canSwitchAccess,
    isAdminOrCeo: isAdminOrCeo,
    isCommandCenterOwner: isCommandCenterOwner,
    getEffectiveRoles: getEffectiveRoles,
    getPrimaryEffectiveRole: getPrimaryEffectiveRole,
    getRolePermissions: getRolePermissions,
    hasPermission: hasPermission,
    canEditRolesAndPermissions: canEditRolesAndPermissions,
    toggleRolePermission: toggleRolePermission,
    isManagerialView: isManagerialView,
    isManagerOrUp: isManagerOrUp,
    isDirectorOrUp: isDirectorOrUp,
    isAdminOrUp: isAdminOrUp,
    isSupervisorOrUp: isSupervisorOrUp,
    isHomeTeamExempt: isHomeTeamExempt,
    getVisibleEmployeesForHome: getVisibleEmployeesForHome,
    isSolariManagementWorkflow: isSolariManagementWorkflow,
    toggleUserRole: toggleUserRole,
    toggleUserStatus: toggleUserStatus,
    deleteUser: deleteUser,
    clockIn: clockIn,
    switchSegment: switchSegment,
    startBreak: startBreak,
    setShiftAuxState: setShiftAuxState,
    endBreak: endBreak,
    clockOut: clockOut,
    setEmployeeLiveStatus: setEmployeeLiveStatus,
    recordShiftActivity: recordShiftActivity,
    enforceIdleClockOuts: enforceIdleClockOuts,
    addManualShift: addManualShift,
    updateShift: updateShift,
    toggleShiftBillable: toggleShiftBillable,
    deleteShift: deleteShift,
    requestPto: requestPto,
    updatePtoStatus: updatePtoStatus,
    generateNextEmployeeId: generateNextEmployeeId,
    addEmployee: addEmployee,
    updateEmployeeOverview: updateEmployeeOverview,
    updateEmployeeCompensation: updateEmployeeCompensation,
    addBillingCycleCredit: addBillingCycleCredit,
    updateEmployeeLifecycle: updateEmployeeLifecycle,
    getOffboardingConfig: getOffboardingConfig,
    setOffboardingConfig: setOffboardingConfig,
    buildOffboardingEmailPayload: buildOffboardingEmailPayload,
    sendOffboardingEmail: sendOffboardingEmail,
    confirmEmployeeOffboarding: confirmEmployeeOffboarding,
    reactivateOffboardedEmployee: reactivateOffboardedEmployee,
    ensurePreviousDayNotificationForEmployee: ensurePreviousDayNotificationForEmployee,
    dispatchAllAgentsPreviousDayNotifications: dispatchAllAgentsPreviousDayNotifications,
    markNotificationRead: markNotificationRead,
    markAllNotificationsRead: markAllNotificationsRead,
    dismissPrevDayBanner: dismissPrevDayBanner,
    updateNotificationSettings: updateNotificationSettings,
    resetDemo: resetDemo,
    exportCsv: exportCsv,
    setTheme: setTheme,
    toggleSidebarCollapsed: toggleSidebarCollapsed,
    setShiftApprovalStatus: setShiftApprovalStatus,
    signOffBillableShift: signOffBillableShift,
    approveShiftsBulk: approveShiftsBulk,
    signOffShiftsBulk: signOffShiftsBulk,
    approveShiftExcessHours: approveShiftExcessHours,
    applyOvertimeRequest: applyOvertimeRequest,
    cancelOvertimeRequest: cancelOvertimeRequest,
    deleteOvertimeRequest: deleteOvertimeRequest,
    markAllSentinelAlertsRead: markAllSentinelAlertsRead,
    clearReadSentinelAlerts: clearReadSentinelAlerts,
    setSentinelChatForwarding: setSentinelChatForwarding,
    approveMonthlyExcessHours: approveMonthlyExcessHours,
    revokeMonthlyExcessHours: revokeMonthlyExcessHours,
    saveAdvanceInvoiceConfig: saveAdvanceInvoiceConfig,
    saveBillablesProjectAdjustments: saveBillablesProjectAdjustments,
    parseInvoiceWithAi: parseInvoiceWithAi,
    importPreviousInvoice: importPreviousInvoice,
    updateArchivedInvoiceStatus: updateArchivedInvoiceStatus,
    deleteArchivedInvoice: deleteArchivedInvoice,
    getOpexSubscriptions: getOpexSubscriptions,
    saveOpexSubscription: saveOpexSubscription,
    toggleOpexBillingCycle: toggleOpexBillingCycle,
    updateOpexPaymentMethod: updateOpexPaymentMethod,
    deleteOpexSubscription: deleteOpexSubscription,
    isExecutiveOrUp: isExecutiveOrUp,
    getOpexAlertConfig: getOpexAlertConfig,
    setOpexAlertConfig: setOpexAlertConfig,
    getOpexDueSoonItems: getOpexDueSoonItems,
    ensureOpexDueNotifications: ensureOpexDueNotifications,
    dismissOpexDueBanner: dismissOpexDueBanner,
    advanceOpexDueDate: advanceOpexDueDate,
    autoAdvancePaidOpexDueDates: autoAdvancePaidOpexDueDates,
    markOpexPaid: markOpexPaid,
    requestMonthlyBillableSignOff: requestMonthlyBillableSignOff,
    signOffMonthlyBillable: signOffMonthlyBillable,
    overrideShiftWorkflowHours: overrideShiftWorkflowHours,
    completeInvoiceWorkflowReview: completeInvoiceWorkflowReview,
    addScheduleShift: addScheduleShift,
    addScheduleBatch: addScheduleBatch,
    updateScheduleShift: updateScheduleShift,
    rescheduleShiftEntry: rescheduleShiftEntry,
    copyPasteScheduleEntry: copyPasteScheduleEntry,
    deleteScheduleShift: deleteScheduleShift,
    requestScheduleSwap: requestScheduleSwap,
    updateScheduleSwapStatus: updateScheduleSwapStatus,
    addManualShiftBatch: addManualShiftBatch,
    addCompensationRequest: addCompensationRequest,
    updateCompensationStatus: updateCompensationStatus,
    addAnnouncement: addAnnouncement,
    updateAnnouncement: updateAnnouncement,
    deleteAnnouncement: deleteAnnouncement,
    requestTimeclockModification: requestTimeclockModification,
    resolveTimeclockModification: resolveTimeclockModification,
    submitPayrollDispute: submitPayrollDispute,
    resolvePayrollDispute: resolvePayrollDispute,
    moveCandidateStage: moveCandidateStage,
    setCandidateApplicantStatus: setCandidateApplicantStatus,
    attachCandidateExam: attachCandidateExam,
    reviewCandidateExam: reviewCandidateExam,
    getHiredCandidateOnboardDraft: getHiredCandidateOnboardDraft,
    linkHiredCandidateToEmployee: linkHiredCandidateToEmployee,
    autoCreateEmployeeFromHiredCandidate: autoCreateEmployeeFromHiredCandidate,
    reportSentinelAlert: reportSentinelAlert,
    addCandidate: addCandidate,
    updateCandidateDetails: updateCandidateDetails,
    syncCandidateTrainingArchives: syncCandidateTrainingArchives,
    deleteCandidate: deleteCandidate,
    saveCandidateContract: saveCandidateContract,
    updateCandidateContractDelivery: updateCandidateContractDelivery,
    signContractByToken: signContractByToken,
    signContractByCeo: signContractByCeo,
    setIntegrationConfig: setIntegrationConfig,
    getLeavePolicyConfig: getLeavePolicyConfig,
    setLeavePolicyConfig: setLeavePolicyConfig,
    getRocketChatConfig: getRocketChatConfig,
    setRocketChatConfig: setRocketChatConfig,
    isRocketChatActive: isRocketChatActive,
    buildRocketChatEmbedUrl: buildRocketChatEmbedUrl,
    getUsPortalBrowserConfig: getUsPortalBrowserConfig,
    resolveUsBrowserUrlForEmployee: resolveUsBrowserUrlForEmployee,
    setUsPortalBrowserConfig: setUsPortalBrowserConfig,
    isUsPortalBrowserActive: isUsPortalBrowserActive,
    sendCandidateContractWorkspaceEmail: sendCandidateContractWorkspaceEmail,
    addRequisition: addRequisition,
    updateRequisition: updateRequisition,
    deleteRequisition: deleteRequisition,
    syncRequisitionOpenings: syncRequisitionOpenings,
    moveCrmDealStage: moveCrmDealStage,
    addCrmDeal: addCrmDeal,
    addCrmStage: addCrmStage,
    generateNextWoNumber: generateNextWoNumber,
    buildWorkorderDraftFromWorkflow: buildWorkorderDraftFromWorkflow,
    addWorkorder: addWorkorder,
    deleteWorkorder: deleteWorkorder,
    signWorkorderClient: signWorkorderClient,
    addWorkspaceLog: addWorkspaceLog,
    recordSimAttempt: recordSimAttempt,
    clearSimAttempts: clearSimAttempts,
    updateWorkspaceLogStatus: updateWorkspaceLogStatus,
    updateWorkspaceLog: updateWorkspaceLog,
    resolveFiFollowUp: resolveFiFollowUp,
    getFiAirtableConfig: getFiAirtableConfig,
    setFiAirtableConfig: setFiAirtableConfig,
    addFiCodebookEntry: addFiCodebookEntry,
    importFiCodebookCsv: importFiCodebookCsv,
    deleteWorkspaceLog: deleteWorkspaceLog,
    addInvoicingRecord: addInvoicingRecord,
    updateInvoicingRecord: updateInvoicingRecord,
    toggleInvoicingReviewFlag: toggleInvoicingReviewFlag,
    getEodReportConfig: getEodReportConfig,
    setEodReportConfig: setEodReportConfig,
    addEodRecipient: addEodRecipient,
    removeEodRecipient: removeEodRecipient,
    normalizeEodRecipients: normalizeEodRecipients,
    sendEodReportEmail: sendEodReportEmail,
    sendApplicantConfirmationEmail: sendApplicantConfirmationEmail,
    savePayrollRun: savePayrollRun,
    savePayslip: savePayslip,
    deletePayslip: deletePayslip,
    sendPayslipFinalApprovalEmail: sendPayslipFinalApprovalEmail,
    finalizePayslipApproval: finalizePayslipApproval,
    deleteInvoicingRecord: deleteInvoicingRecord,
    deleteReportingRecords: deleteReportingRecords,
    clearWorkflowReportingData: clearWorkflowReportingData,
    importInvoicingCsvRows: importInvoicingCsvRows,
    isCaliforniaAssignedCityRow: isCaliforniaAssignedCityRow,
    isExcludedRiversideRow: isExcludedRiversideRow,
    getFiOutboundQueue: getFiOutboundQueue,
    claimFiOutboundJob: claimFiOutboundJob,
    releaseFiOutboundJob: releaseFiOutboundJob,
    completeFiOutboundJob: completeFiOutboundJob,
    updateFiOutboundJobMeta: updateFiOutboundJobMeta,
    importArsBatchRows: importArsBatchRows,
    pingArsRingCentral: pingArsRingCentral,
    getArsOutboundTelemetry: getArsOutboundTelemetry,
    recordArsWorkspaceAccess: recordArsWorkspaceAccess,
    saveArsGeminiPortalGuide: saveArsGeminiPortalGuide,
    normalizePortalGuideKey: normalizePortalGuideKey,
    askGeminiPortalNav: askGeminiPortalNav,
    requeueFiOutboundJob: requeueFiOutboundJob,
    importFiOutboundRows: importFiOutboundRows,
    canUserAccessChannel: canUserAccessChannel,
    getChatChannels: getChatChannels,
    createChatChannel: createChatChannel,
    getChannelMembers: getChannelMembers,
    addMembersToChannel: addMembersToChannel,
    removeMemberFromChannel: removeMemberFromChannel,
    syncEmployeesFromSlack: syncEmployeesFromSlack,
    sendChatMessage: sendChatMessage,
    extractChatMentions: extractChatMentions,
    markChatChannelRead: markChatChannelRead,
    dismissChatMentionBanner: dismissChatMentionBanner,
    getChatUnreadSummary: getChatUnreadSummary,
    triggerTestMentionAlert: triggerTestMentionAlert,
    initCrossWindowSync: initCrossWindowSync,
    toggleChatReaction: toggleChatReaction,
    editChatMessage: editChatMessage,
    toggleChatPin: toggleChatPin,
    deleteChatMessage: deleteChatMessage,
    applyRealtimeChatMessage: applyRealtimeChatMessage,
    applyRealtimeChatUpdate: applyRealtimeChatUpdate,
    applyRealtimeChatDelete: applyRealtimeChatDelete,
    applyRealtimeMention: applyRealtimeMention,
    prependChatHistory: prependChatHistory,
    getCloudAuthToken: getCloudAuthToken,
    importSlackData: importSlackData,
    callBackendApi: callBackendApi,
    syncAuthenticatedUser: syncAuthenticatedUser,
    configureCloudSync: configureCloudSync,
    isCloudSyncEnabled: isCloudSyncEnabled,
    getApiBaseUrl: getApiBaseUrl,
    isCloudUserSynced: isCloudUserSynced,
    resetCloudSyncSession: resetCloudSyncSession,
    applyRemoteState: applyRemoteState,
    fetchCloudState: fetchCloudState,
    pushStateToCloud: pushStateToCloud,
    syncUserWithCloud: syncUserWithCloud,
    getCloudSyncStatus: getCloudSyncStatus,
    hasPendingCloudMutations: hasPendingCloudMutations,
    provisionClerkUser: provisionClerkUser,
    provisionEmployeeVpn: provisionEmployeeVpn,
    getEmployeeVpnConfig: getEmployeeVpnConfig,
    toggleEmployeeVpn: toggleEmployeeVpn,
    revokeEmployeeVpn: revokeEmployeeVpn,
    getSystemControlStatus: getSystemControlStatus,
    setVpnRoutingMode: setVpnRoutingMode,
    bulkToggleVpnPeers: bulkToggleVpnPeers,
    testResidentialProxy: testResidentialProxy,
    getRocketChatUpdaterStatus: getRocketChatUpdaterStatus,
    triggerRocketChatUpdate: triggerRocketChatUpdate,
    getSecurityPosture: getSecurityPosture,
    saveSecurityHardening: saveSecurityHardening,
    triggerAntigravityHardening: triggerAntigravityHardening,
    getScheduledProdPush: getScheduledProdPush,
    scheduleProdPush: scheduleProdPush,
    cancelScheduledProdPush: cancelScheduledProdPush,
    rollbackProdPush: rollbackProdPush,
    getReleaseKanban: getReleaseKanban,
    syncReleaseKanban: syncReleaseKanban,
    saveReleaseKanbanCard: saveReleaseKanbanCard,
    deleteReleaseKanbanCard: deleteReleaseKanbanCard,
    scheduleQaRolloutPush: scheduleQaRolloutPush,
    runTimeclockMonitorAudit: runTimeclockMonitorAudit,
    runTimeclockMonitorRepair: runTimeclockMonitorRepair,
    toggleTimeclockMonitorAutoHeal: toggleTimeclockMonitorAutoHeal,
    archiveTimeclockFinding: archiveTimeclockFinding,
    inferAiInterviewLevel: inferAiInterviewLevel,
    createAiInterviewSession: createAiInterviewSession,
    sendAiInterviewInviteEmail: sendAiInterviewInviteEmail,
    getAiInterviewTemplates: getAiInterviewTemplates,
    saveAiInterviewTemplate: saveAiInterviewTemplate,
    getAiInterviewSessions: getAiInterviewSessions,
    getAiInterviewSessionDetail: getAiInterviewSessionDetail,
    scoreAiInterviewSession: scoreAiInterviewSession,
    saveAiInterviewDecision: saveAiInterviewDecision,
    uploadAiInterviewAsset: uploadAiInterviewAsset,
    createOnboardingSession: createOnboardingSession,
    startCandidateOnboarding: startCandidateOnboarding,
    buildSignedPositionSnapshot: buildSignedPositionSnapshot,
    sendOnboardingInviteEmail: sendOnboardingInviteEmail,
    getOnboardingTemplates: getOnboardingTemplates,
    saveOnboardingTemplate: saveOnboardingTemplate,
    saveOnboardingSettings: saveOnboardingSettings,
    getOnboardingSessions: getOnboardingSessions,
    verifyOnboardingDoc: verifyOnboardingDoc,
    reverifyOnboardingSession: reverifyOnboardingSession,
    getSignedOnboardingDocUrl: getSignedOnboardingDocUrl,
    isEmployeeProfileIncomplete: isEmployeeProfileIncomplete,
    requestEmployeeProfileUpdate: requestEmployeeProfileUpdate,
    bulkRequestEmployeeProfileUpdates: bulkRequestEmployeeProfileUpdates,
    activateOnboardingSession: activateOnboardingSession,
    retryOnboardingRocketChat: retryOnboardingRocketChat,
    generateOnboardingTts: generateOnboardingTts,
    uploadOnboardingMedia: uploadOnboardingMedia,
    runSyncIntegrityAudit: runSyncIntegrityAudit,
    clearSyncIntegrityMonitor: clearSyncIntegrityMonitor,
    fixCapturedBug: fixCapturedBug,
    getSignedPublicReportLink: getSignedPublicReportLink,
    reportClientBug: reportClientBug,
    fetchLiveAirtableFiCodebook: fetchLiveAirtableFiCodebook,
    fetchLiveAirtableBases: fetchLiveAirtableBases,
    fetchLiveAirtableTables: fetchLiveAirtableTables,
    fetchLiveAirtableRecords: fetchLiveAirtableRecords,
    fetchLiveAirtableContractorSearch: fetchLiveAirtableContractorSearch,
    generateAiSitePlan: generateAiSitePlan,
    scanFiGuidebookWithAi: scanFiGuidebookWithAi,
    triggerAntigravityManualFix: triggerAntigravityManualFix,
    getAntigravityManualFixJobs: getAntigravityManualFixJobs,
    updateAntigravityManualFixStatus: updateAntigravityManualFixStatus,
    archiveFixedSentinelAlerts: archiveFixedSentinelAlerts,
    reportSentinelAlert: reportSentinelAlert,
    reportApiErrorToCommandCenter: reportApiErrorToCommandCenter,
    checkActiveOverbreaks: checkActiveOverbreaks,
    checkOverdueShifts: checkOverdueShifts,
    hasPendingShiftSync: hasPendingShiftSync,
    flushPendingTimeclockSync: flushPendingTimeclockSync,
    flushTimeclockKeepaliveSync: flushTimeclockKeepaliveSync,
    getLastClockOutSyncPromise: getLastClockOutSyncPromise,
    mergeBreaksMonotonic: mergeBreaksMonotonic,
    logFailedTimeclockAction: logFailedTimeclockAction,
    isTimeclockOnlyPushForTest: isTimeclockOnlyPush,
    getWisePayrollStatus: getWisePayrollStatus,
    previewWisePayrollBatch: previewWisePayrollBatch,
    executeWisePayrollBatch: executeWisePayrollBatch,
    getWisePayrollBatches: getWisePayrollBatches,
    WISE_PH_BANKS: WISE_PH_BANKS,
    updateEmployeeWiseProfile: updateEmployeeWiseProfile,
    getWiseReadinessSummary: getWiseReadinessSummary,
    fetchWiseRecipients: fetchWiseRecipients,
    syncWiseRecipients: syncWiseRecipients,
    isQaOrSupervisorOrUp: isQaOrSupervisorOrUp,
    LEDGER_CORRECTION_FIELDS: LEDGER_CORRECTION_FIELDS,
    getLedgerRecordSnapshot: getLedgerRecordSnapshot,
    applyLedgerCorrection: applyLedgerCorrection,
    submitLedgerCorrectionRequest: submitLedgerCorrectionRequest,
    resolveLedgerCorrectionRequest: resolveLedgerCorrectionRequest,
    recordRingCentralTelemetry: recordRingCentralTelemetry,
    getRingCentralTelemetry: getRingCentralTelemetry,
    setRingCentralConfig: setRingCentralConfig,
    getCascadingFilterOptions: getCascadingFilterOptions,
    notifyLedgerCorrectionRocketChat: notifyLedgerCorrectionRocketChat
  };
})(window);
