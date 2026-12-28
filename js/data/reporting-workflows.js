(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  Solari.Data = Solari.Data || {};

  var WORKFLOW_REPORT_CONFIGS = {
    workflows: [
      {
        id: 'ipermit-final-inspection',
        label: 'Final Inspection',
        statuses: ['Scheduled', 'Follow-Up', 'Unresolved', 'Future Dated'],
        dimensions: {
          schedulingChannel: ['Portal Scheduling', 'Phone Scheduling', 'Email', 'Voicemail'],
          inspectionType: ['Electrical', 'Mechanical', 'Plumbing'],
          jobSource: ['iPermit Pro Queue', 'JotForm', 'Inbound Call', 'Voicemail / Text Line']
        },
        dispositionsByStatus: {
          'Scheduled': [
            'Confirmed – Portal Scheduling',
            'Confirmed – Phone Scheduling',
            'Confirmed – Email',
            'Rescheduled (Confirmed)'
          ],
          'Follow-Up': [
            'Voicemail Left (24–48h SLA)',
            'No Answer / Callback Needed',
            'Awaiting Homeowner Availability',
            'Awaiting City Callback / Confirmation',
            'Awaiting Contractor Info / Site Readiness',
            'Text / Email Sent – Awaiting Reply'
          ],
          'Future Dated': [
            'Homeowner Requested Future Date',
            '7-Day Advance Notice Window',
            'City Calendar Full – Next Available',
            'Pending Install / HERS Completion'
          ],
          'Unresolved': [
            'Homeowner Unreachable (Max Attempts)',
            'Wrong / Disconnected Number',
            'Permit Expired – Needs Renewal',
            'City Portal Down / Technical Blocker',
            'Job Cancelled / On Hold',
            'Discrepancy – Escalated to Supervisor'
          ]
        },
        kpis: {
          primaryConversion: 'Scheduled / Total Touched',
          agingStatuses: ['Follow-Up', 'Unresolved'],
          agingBucketsHours: [24, 48],
          pipelineStatus: 'Future Dated',
          targets: { qaScoreMinPct: 85, errorRateMaxPct: 5, outlierMinSec: 10, outlierMaxSec: 3600 }
        }
      },
      {
        id: 'ipermit-permit-application',
        label: 'Permit Application',
        statuses: ['Pending', 'Submitted', 'Needs Attention', 'Completed', 'On Hold', 'Apply for Refunds'],
        dimensions: {
          filingChannel: ['Online Portal', 'OTC (Field Runner)']
        },
        dispositionsByStatus: {
          'Submitted': ['Submitted – Proof Captured', 'Resubmitted – City Corrections Cleared'],
          'Completed': ['Permit Issued & Verified'],
          'Needs Attention': [
            'Missing City Business License',
            'Missing CF1R / LOA / Site Plan',
            'City Corrections Required',
            'Portal Account / Licensing Error',
            'Unregistered H/O – Grant Deed Needed',
            'CSLB / Workers\' Comp Issue'
          ],
          'Pending': ['In Progress – Pre-Filing / CSLB Check', 'Awaiting City Review'],
          'On Hold': ['Contractor Requested Hold', 'Awaiting Homeowner / Scope Clarification'],
          'Apply for Refunds': ['Job Cancelled – Refund Requested', 'Duplicate / Overpayment Refund']
        },
        kpis: {
          primaryConversion: '(Submitted + Completed) / Total Touched',
          agingStatuses: ['Pending', 'Needs Attention', 'On Hold'],
          agingBucketsHours: [24, 48],
          targets: { qaScoreMinPct: 85, errorRateMaxPct: 5, outlierMinSec: 15, outlierMaxSec: 5400 }
        }
      },
      {
        id: 'ipermit-mailing',
        label: 'Mailing',
        statuses: ['Completed', 'Waiting for OG', 'Pending / Blocked', 'Permit Renewal Needed', 'Excluded / Skipped'],
        dimensions: {
          subWorkflow: ['HVAC CF1R (CHEERS)', 'Non-HVAC Manual CF1R', 'Mailing Packet Dispatch'],
          deliveryChannel: ['Digital Email', 'Physical Mailout (PaperCut)', 'Both', 'N/A (CF1R Only)'],
          permitMode: ['Online / Digital', 'OTC (Waiting for OG)']
        },
        dispositionsByStatus: {
          'Completed': [
            'CF1R Signed, CIF Sent & Uploaded',
            'CF1R Signed – No H/O Email (Print CIF & P)',
            'Non-HVAC CF1R Routed to Runner',
            'Master Packet Emailed to Homeowner',
            'Master Packet Printed via PaperCut'
          ],
          'Waiting for OG': ['Packet Compiled – Permit Docs Skipped (Office Attaches OG)'],
          'Pending / Blocked': [
            'CHEERS / iPermit Pro Login or Upload Error',
            'PaperCut Printer Hold / Offline',
            'Missing Equipment Model / Contractor Clarification'
          ],
          'Permit Renewal Needed': ['Expired / Expiring Permit – Renewal Job Created'],
          'Excluded / Skipped': [
            'Wall Furnace Only',
            'Mobile Home',
            'Cisco Mechanical Filter',
            'Commercial – Requires Mgmt Approval'
          ]
        },
        kpis: {
          primaryConversion: 'Completed / (Total Touched - Excluded / Skipped)',
          agingStatuses: ['Pending / Blocked', 'Waiting for OG'],
          agingBucketsHours: [24, 48],
          targets: { qaScoreMinPct: 85, errorRateMaxPct: 5, outlierMinSec: 10, outlierMaxSec: 3600 }
        }
      }
    ]
  };

  var configById = {};
  var dispToStatusByWf = {};
  (WORKFLOW_REPORT_CONFIGS.workflows || []).forEach(function (wf) {
    if (!wf || !wf.id) return;
    configById[wf.id] = wf;
    var map = {};
    var bySt = wf.dispositionsByStatus || {};
    Object.keys(bySt).forEach(function (stName) {
      (bySt[stName] || []).forEach(function (dLabel) {
        map[String(dLabel || '').toLowerCase()] = stName;
      });
    });
    dispToStatusByWf[wf.id] = map;
  });

  function getWorkflowConfig(wfId) {
    return configById[String(wfId || '')] || null;
  }

  function normalizeFiChannel(rawChannel, rawNotes, rawDisposition) {
    var ch = String(rawChannel || '').trim();
    var chLow = ch.toLowerCase();
    var dispLow = String(rawDisposition || '').toLowerCase();
    var noteLow = String(rawNotes || '').toLowerCase();
    if (chLow === 'portal scheduling' || chLow === 'portal' || chLow.indexOf('portal') !== -1) return 'Portal Scheduling';
    if (chLow === 'phone scheduling' || chLow === 'phone' || chLow === 'live rep' || chLow.indexOf('phone') !== -1 || chLow.indexOf('ivr') !== -1) return 'Phone Scheduling';
    if (chLow === 'email' || chLow.indexOf('email') !== -1) return 'Email';
    if (chLow === 'voicemail' || chLow === 'vm' || chLow.indexOf('voicemail') !== -1) return 'Voicemail';
    if (dispLow.indexOf('vm') !== -1 || dispLow.indexOf('voicemail') !== -1 || noteLow.indexOf('voicemail') !== -1) return 'Voicemail';
    if (dispLow.indexOf('email') !== -1) return 'Email';
    if (dispLow.indexOf('portal') !== -1) return 'Portal Scheduling';
    if (noteLow.indexOf('outbound ca') !== -1 || dispLow.indexOf('callback') !== -1 || dispLow.indexOf('no answer') !== -1) return 'Phone Scheduling';
    return ch || 'Portal Scheduling';
  }

  function normalizeFiJobSource(rawSource, rawNotes) {
    var src = String(rawSource || '').trim();
    var low = src.toLowerCase();
    var nLow = String(rawNotes || '').toLowerCase();
    if (low === 'jotform' || low.indexOf('jotform') !== -1) return 'JotForm';
    if (low === 'phone call' || low === 'inbound call' || low.indexOf('inbound') !== -1) return 'Inbound Call';
    if (low === 'voicemail / text line' || low.indexOf('voicemail') !== -1 || low.indexOf('text') !== -1) return 'Voicemail / Text Line';
    if (low === 'ipermit pro queue' || low === 'email' || low.indexOf('queue') !== -1 || nLow.indexOf('outbound ca') !== -1) return 'iPermit Pro Queue';
    return src || 'iPermit Pro Queue';
  }

  function normalizeFiInspectionType(rawType, rawJobType) {
    var t = String(rawType || rawJobType || '').trim();
    var low = t.toLowerCase();
    if (!t) return 'Mechanical Final';
    if (low.indexOf('hers') !== -1) return 'HERS Test';
    if (low.indexOf('plumb') !== -1 || low.indexOf('water heater') !== -1 || low.indexOf('repipe') !== -1) return 'Plumbing';
    if (low.indexOf('hvac') !== -1 || low.indexOf('a/c') !== -1 || low.indexOf('ac ') !== -1 || low.indexOf('furnace') !== -1 || low.indexOf('heat pump') !== -1) return 'HVAC Replacement';
    if (low.indexOf('mech') !== -1 || low === 'final') return 'Mechanical Final';
    return 'Other';
  }

  function normalizeFinalInspectionRecord(raw) {
    var r = raw || {};
    var rawDisp = String(r.disposition || r.status || r.lastDisposition || r.queueStatus || '').trim();
    var low = rawDisp.toLowerCase();
    var tagsArr = Array.isArray(r.tags) ? r.tags.map(function (t) { return String(t || '').toLowerCase(); }) : [];
    var hasFutureTag = tagsArr.some(function (t) { return t.indexOf('future date') !== -1; });
    if (low === 'invoiced') {
      var snLow = String(r.summaryNotes || '').toLowerCase();
      var jnLow = String(r.jobNumber || r.caseNumber || '').trim().toLowerCase();
      if (hasFutureTag || String(r.summaryTemplate || '') === 'future-date' || snLow.indexOf('set future date') !== -1) {
        rawDisp = 'Future Date';
      } else if (!String(r.homeownerName || '').trim() || jnLow === 'na' || jnLow === 'n/a' || jnLow.indexOf('wrong number') !== -1) {
        rawDisp = 'No Details Provided';
      } else {
        rawDisp = 'Final Scheduled';
      }
      low = rawDisp.toLowerCase();
    }
    var channel = normalizeFiChannel(r.schedulingChannel, r.notes || r.callNote, rawDisp);
    var jobSource = normalizeFiJobSource(r.jobSource, r.notes || r.callNote);
    var inspectionType = normalizeFiInspectionType(r.inspectionType, r.jobType);
    var targetDate = String(r.preferredDate || r.scheduledDate || r.schedDate || r.followUpDueDate || '').trim();

    var fiMap = dispToStatusByWf['ipermit-final-inspection'] || {};
    var mappedStatus = fiMap[low] || '';
    var normalizedDisp = rawDisp;

    if (!mappedStatus) {
      if (low === 'future dated' || low === 'future date' || (hasFutureTag && low.indexOf('scheduled') === -1)) {
        mappedStatus = 'Future Dated';
        if (!rawDisp || low === 'future date' || low === 'future dated') {
          normalizedDisp = 'Homeowner Requested Future Date';
        }
      } else if (
        low === 'scheduled' ||
        low === 'final scheduled' ||
        low === 'rough scheduled' ||
        low === 're scheduled' ||
        low === 'completed' ||
        low.indexOf('confirmed') !== -1
      ) {
        mappedStatus = 'Scheduled';
        if (low === 're scheduled' || low.indexOf('resched') !== -1) {
          normalizedDisp = 'Rescheduled (Confirmed)';
        } else if (low === 'final scheduled' || low === 'rough scheduled' || low === 'scheduled' || low === 'completed') {
          if (channel === 'Phone Scheduling') normalizedDisp = 'Confirmed – Phone Scheduling';
          else if (channel === 'Email') normalizedDisp = 'Confirmed – Email';
          else normalizedDisp = 'Confirmed – Portal Scheduling';
        }
      } else if (
        low === 'unresolved' ||
        low === 'no details provided' ||
        low === 'hold' ||
        low === 'hold / not ready' ||
        low === 'failed' ||
        low === 'needs attention' ||
        low.indexOf('needs attention') !== -1 ||
        low.indexOf('og / permit') !== -1 ||
        low === 'cancelled' ||
        low === 'canceled' ||
        low === 'customer declined' ||
        low.indexOf('expired') !== -1 ||
        low.indexOf('unreachable') !== -1 ||
        low.indexOf('disconnected') !== -1 ||
        low.indexOf('escalat') !== -1 ||
        low.indexOf('blocker') !== -1
      ) {
        mappedStatus = 'Unresolved';
        if (low.indexOf('expired') !== -1 || low.indexOf('og / permit') !== -1) {
          normalizedDisp = 'Permit Expired – Needs Renewal';
        } else if (low === 'cancelled' || low === 'canceled' || low === 'customer declined' || low === 'hold' || low === 'hold / not ready') {
          normalizedDisp = 'Job Cancelled / On Hold';
        } else if (low === 'needs attention' || low === 'failed') {
          normalizedDisp = 'Discrepancy – Escalated to Supervisor';
        }
      } else {
        mappedStatus = 'Follow-Up';
        if (low.indexOf('vm') !== -1 || low.indexOf('voicemail') !== -1) {
          normalizedDisp = 'Voicemail Left (24–48h SLA)';
        } else if (low.indexOf('no answer') !== -1 || low.indexOf('callback') !== -1 || low === 'no result') {
          normalizedDisp = 'No Answer / Callback Needed';
        } else if (low.indexOf('emailed city') !== -1 || low.indexOf('pending city') !== -1) {
          normalizedDisp = 'Awaiting City Callback / Confirmation';
        } else if (low.indexOf('mail certified') !== -1 || low.indexOf('certified mail') !== -1 || low.indexOf('certified letter') !== -1) {
          normalizedDisp = 'Mail Certified Letter';
        } else if (low.indexOf('text') !== -1) {
          normalizedDisp = 'Text / Email Sent – Awaiting Reply';
        } else if (!normalizedDisp || low === 'pending' || low === 'follow-up' || low === 'follow-up required' || low === 'new') {
          normalizedDisp = 'Awaiting Homeowner Availability';
        }
      }
    }

    return {
      coreStatus: mappedStatus,
      disposition: normalizedDisp || mappedStatus,
      rawDisposition: rawDisp || mappedStatus,
      schedulingChannel: channel,
      inspectionType: inspectionType,
      jobSource: jobSource,
      targetDate: targetDate
    };
  }

  function getOutlierBounds(wfId) {
    var cfg = getWorkflowConfig(wfId);
    var t = (cfg && cfg.kpis && cfg.kpis.targets) || {};
    return {
      minSec: Number(t.outlierMinSec) || 10,
      maxSec: Number(t.outlierMaxSec) || 3600
    };
  }

  function isHandlingOutlier(handlingSec, wfId) {
    var s = Number(handlingSec) || 0;
    if (s <= 0) return false;
    var b = getOutlierBounds(wfId);
    return s < b.minSec || s > b.maxSec;
  }

  Solari.Data.WORKFLOW_REPORT_CONFIGS = WORKFLOW_REPORT_CONFIGS;
  Solari.Data.ReportingWorkflows = {
    configs: WORKFLOW_REPORT_CONFIGS,
    getWorkflowConfig: getWorkflowConfig,
    normalizeFinalInspectionRecord: normalizeFinalInspectionRecord,
    normalizeFiChannel: normalizeFiChannel,
    normalizeFiJobSource: normalizeFiJobSource,
    normalizeFiInspectionType: normalizeFiInspectionType,
    getOutlierBounds: getOutlierBounds,
    isHandlingOutlier: isHandlingOutlier
  };
})(window);
