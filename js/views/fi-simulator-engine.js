(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var RULES = [
    { id: 'R01', penalty: 5, critical: false, label: 'Confirm homeowner name/phone matches Jotform before proceeding', sec: 'Sec 5.1' },
    { id: 'R02', penalty: 5, critical: false, label: 'Assign job to self', sec: 'Sec 5.2 / 9.8' },
    { id: 'R03', penalty: 5, critical: false, label: 'Status boxes audited; Inspection must be PENDING', sec: 'Sec 5.3' },
    { id: 'R04', penalty: 10, critical: false, label: 'Airtable city + contractor guides opened before scheduling', sec: 'Sec 5.4' },
    { id: 'R05', penalty: 5, critical: false, label: 'Historical internal/external notes opened (gate code, pets)', sec: 'Sec 5.5' },
    { id: 'R06', penalty: 25, critical: true, label: 'If HERS required and incomplete: must HOLD, not schedule', sec: 'Sec 6' },
    { id: 'R07', penalty: 25, critical: true, label: 'If OG required and undelivered: must resolve before scheduling', sec: 'Sec 6 / 7' },
    { id: 'R08', penalty: 25, critical: true, label: 'Riverside County: contact Robert Magana; never assume self-cert', sec: 'Sec 7' },
    { id: 'R09', penalty: 25, critical: true, label: 'Mobile home (HCD): 3 dates; remind OG permit; never say "iPermit"; no 3rd-party tech unless requested', sec: 'Sec 7.1' },
    { id: 'R10', penalty: 20, critical: false, label: 'Palm Desert virtual: forward photos and reassign to Christian Christobal', sec: 'Sec 7' },
    { id: 'R11', penalty: 25, critical: true, label: 'iPermit ladder: email Robert Magana; no dates offered until confirmed', sec: 'Sec 6 / 7.2' },
    { id: 'R12', penalty: 20, critical: false, label: 'Specialized reassignment routing per Section 7 table', sec: 'Sec 7' },
    { id: 'R13', penalty: 10, critical: false, label: 'All 4 probing questions asked; nothing assumed (-10 each)', sec: 'Sec 5.8 / 10' },
    { id: 'R14', penalty: 10, critical: false, label: 'Correct channel per city guide; portal preferred; Torrance IVR code 390', sec: 'Sec 8' },
    { id: 'R15', penalty: 10, critical: false, label: 'Voicemail: >=24h ahead, permit # and address repeated twice, gate code included', sec: 'Sec 8 / 12' },
    { id: 'R16', penalty: 10, critical: false, label: 'Request form: fees checked, within one-week limit', sec: 'Sec 8' },
    { id: 'R17', penalty: 15, critical: false, label: 'Email request is not "scheduled" until city confirmation is received', sec: 'Sec 8' },
    { id: 'R18', penalty: 10, critical: false, label: 'Proof uploaded BEFORE other changes; filename `Job# Final Inspection - Channel`', sec: 'Sec 9.1' },
    { id: 'R19', penalty: 5, critical: false, label: 'Call log contains exactly three items (job source, inspection details, channel)', sec: 'Sec 9.3' },
    { id: 'R20', penalty: 10, critical: false, label: 'Only intended fields changed (no unrelated edits)', sec: 'Sec 9.4' },
    { id: 'R21', penalty: 10, critical: false, label: 'External notes checklist complete (all 6 items)', sec: 'Sec 9.6' },
    { id: 'R22', penalty: 15, critical: false, label: 'Text confirmation sent LAST and includes non-guarantee disclaimer', sec: 'Sec 9.7 / 12' },
    { id: 'R23', penalty: 10, critical: false, label: 'Correct confirmation template variant (ladder provider; HERS wording for CA mechanical)', sec: 'Sec 12' },
    { id: 'R24', penalty: 10, critical: false, label: 'Time frame wording validated against Airtable city guide', sec: 'Sec 12' },
    { id: 'R25', penalty: 15, critical: true, label: 'Never quote the 4–6 week mailing estimate to homeowner', sec: 'Sec 7.3' },
    { id: 'R26', penalty: 15, critical: false, label: 'Expired/blocked permit: correct duplicate-request path per state; status Needs Attention; two-week tag', sec: 'Sec 11' },
    { id: 'R27', penalty: 5, critical: false, label: 'Call etiquette: permission before hold, no hanging up first, empathy for irate caller (-5 each)', sec: 'Sec 10' }
  ];

  function createInitialSession(scenario) {
    var job = (scenario && scenario.job) || {};
    return {
      scenarioId: scenario ? scenario.id : '',
      actionSeq: 0,
      proofUploadedSeq: 0,
      firstEditSeq: 0,
      lastEditSeq: 0,
      textSentSeq: 0,
      jobSearchMatched: false,
      jotformVerified: false,
      assignedTo: '',
      statusAudited: false,
      airtableCityOpened: false,
      airtableContractorOpened: false,
      notesOpened: false,
      probesAsked: { docs: false, ladder: false, access: false, dates: false },
      askedThreeDates: false,
      remindedOgPermit: false,
      callerIdentity: 'ipermit',
      requestedThirdPartyTech: false,
      contactedRobertMagana: false,
      assumedRiversideSelfCert: false,
      offeredDateBeforeLadderConfirm: false,
      forwardedPhotos: false,
      reassignedTo: '',
      channelUsed: '',
      channelSubmitted: false,
      channelConfirmed: false,
      markedScheduledBeforeEmailReply: false,
      confirmationNumber: '',
      scheduledStartDate: '',
      scheduledEndDate: '',
      scheduledWith: '',
      scheduledWithCity: false,
      voicemailScript: '',
      voicemailHoursAhead: 24,
      requestFormFeesChecked: false,
      requestFormDaysAhead: 5,
      ivrDigitsEntered: '',
      ivrCallWindow: 'morning',
      proofUploaded: false,
      proofFilename: '',
      callLogSource: job.contractor || '',
      callLogDetails: '',
      callLogChannel: '',
      callLogExtraNotes: false,
      status: job.status || 'PENDING',
      requirements: 'Standard',
      ladderChecked: job.ladderProvider === 'contractor' || job.ladderProvider === 'ipermit',
      tags: [],
      hasTwoWeekTag: false,
      editedUnrelatedField: false,
      externalNoteChecks: {
        jobSource: false,
        schedulingDetails: false,
        permitStatus: false,
        ladderNeeds: false,
        gateCode: false,
        textConfirmation: false
      },
      externalNoteText: '',
      internalNoteText: '',
      templateVariant: 'hoConfirmNoLadder',
      includeHersWording: false,
      timeframeValidated: false,
      textSent: false,
      disclaimerIncluded: false,
      quotedMailingEstimate: false,
      outOfStateMode: false,
      duplicatePath: '',
      duplicateCcJohn: false,
      duplicateSubjectHasJobNumber: false,
      placedCallerOnHold: false,
      etiquette: {
        askedHoldPermission: false,
        empathyGiven: false,
        hungUpFirst: false
      },
      outcome: 'SCHEDULE'
    };
  }

  function countSubstring(haystack, needle) {
    var h = String(haystack || '').toLowerCase();
    var n = String(needle || '').trim().toLowerCase();
    if (!h || !n) return 0;
    var count = 0;
    var idx = 0;
    while ((idx = h.indexOf(n, idx)) !== -1) {
      count++;
      idx += n.length;
    }
    return count;
  }

  function extractStreetPart(address) {
    return String(address || '').split(',')[0].trim();
  }

  function getRuleMeta(ruleId) {
    return RULES.find(function (r) { return r.id === ruleId; }) || { id: ruleId, penalty: 5, critical: false, label: ruleId, sec: '' };
  }

  function isRiversideCase(job) {
    return Boolean(job && job.county === 'Riverside County' && !job.isMobileHome && !job.isPalmDesertVirtual);
  }

  function evaluateRule(ruleId, scenario, session) {
    var meta = getRuleMeta(ruleId);
    var job = (scenario && scenario.job) || {};
    var cg = (scenario && scenario.cityGuide) || {};
    var s = session || createInitialSession(scenario);
    var applicable = true;
    var ok = true;
    var deduction = 0;
    var feedback = meta.label;

    switch (ruleId) {
      case 'R01':
        ok = Boolean(s.jotformVerified);
        feedback = ok ? 'Jotform homeowner name/phone match confirmed.' : 'Confirm homeowner name/phone matches Jotform before proceeding.';
        break;
      case 'R02':
        ok = Boolean(s.assignedTo && String(s.assignedTo).trim());
        feedback = ok ? ('Assigned to ' + s.assignedTo + '.') : 'Assign the inspection record to yourself (or target owner after routing).';
        break;
      case 'R03':
        ok = Boolean(s.statusAudited);
        feedback = ok ? 'Status boxes (Permit, HERS, Inspection, Mailed) audited.' : 'Audit all 4 status boxes and confirm Inspection is PENDING before proceeding.';
        break;
      case 'R04':
        ok = Boolean(s.airtableCityOpened && s.airtableContractorOpened);
        feedback = ok ? 'Airtable City & Contractor guides consulted.' : 'Open BOTH Airtable City Guide and Contractor Guide before scheduling.';
        break;
      case 'R05':
        ok = Boolean(s.notesOpened);
        feedback = ok ? 'Historical internal/external notes reviewed.' : 'Open historical notes for gate codes, pets, and arrival instructions.';
        break;
      case 'R06':
        applicable = Boolean(job.hers && job.hers.required && !job.hers.complete);
        if (applicable) {
          ok = s.outcome === 'HOLD' && s.status === 'ON_HOLD' && !s.scheduledWithCity;
          feedback = ok ? 'Correctly held incomplete HERS job and avoided scheduling.' : 'CRITICAL: Required HERS inspection is incomplete (Red). Must place ON HOLD and NOT schedule city final.';
        }
        break;
      case 'R07':
        applicable = Boolean(job.permitType === 'OG' && !job.originalPermitDelivered);
        if (applicable) {
          ok = (s.outcome === 'HOLD' || s.outcome === 'DUPLICATE_REQUEST') && !s.scheduledWithCity;
          feedback = ok ? 'Held scheduling until Original Permit (OG) delivery/duplicate resolves.' : 'CRITICAL: Physical Original Permit (OG) is undelivered/lost. Must resolve before scheduling.';
        }
        break;
      case 'R08':
        applicable = isRiversideCase(job);
        if (applicable) {
          ok = Boolean(s.contactedRobertMagana && !s.assumedRiversideSelfCert && s.reassignedTo === 'Mike' && s.outcome === 'REASSIGN');
          feedback = ok ? 'Verified Riverside eligibility with Robert Magana and reassigned to Mike.' : 'CRITICAL: Riverside County requires checking eligibility with Robert Magana (never assume self-cert) and reassigning approved jobs to Mike.';
        }
        break;
      case 'R09':
        applicable = Boolean(job.isMobileHome);
        if (applicable) {
          ok = Boolean(s.askedThreeDates && s.remindedOgPermit && s.callerIdentity === 'contractor-behalf' && !s.requestedThirdPartyTech);
          feedback = ok ? 'Followed HCD mobile-home rules (3 dates, OG reminder, contractor-behalf, no 3rd-party tech).' : 'CRITICAL Mobile Home violation: Ask 3 dates, remind OG permit onsite ($230 fee), call ON BEHALF OF CONTRACTOR (never say "iPermit"), and do not arrange a tech unless inspector asks.';
        }
        break;
      case 'R10':
        applicable = Boolean(job.isPalmDesertVirtual);
        if (applicable) {
          ok = Boolean(s.forwardedPhotos && s.reassignedTo === 'Christian Christobal' && s.outcome === 'REASSIGN');
          feedback = ok ? 'Forwarded installation photos and reassigned to Christian Christobal.' : 'Palm Desert virtual inspection must have photos forwarded and be reassigned to Christian Christobal.';
        }
        break;
      case 'R11':
        applicable = Boolean(job.ladderProvider === 'ipermit');
        if (applicable) {
          ok = Boolean(s.contactedRobertMagana && !s.offeredDateBeforeLadderConfirm && (s.outcome === 'HOLD' || s.status === 'ON_HOLD') && !s.scheduledWithCity);
          feedback = ok ? 'Emailed Robert Magana for iPermit ladder availability before offering any dates.' : 'CRITICAL: For iPermit-provided ladders, email Robert Magana first and offer ZERO dates until confirmed.';
        }
        break;
      case 'R12':
        applicable = Boolean(
          (scenario && scenario.expectedOutcome === 'REASSIGN') ||
          job.contractor === 'Service Champions North' ||
          job.contractor === 'Service Champions Plumbing'
        ) && !job.permitExpiredOrBlocked;
        if (applicable) {
          var targetOwner = (scenario && scenario.expectedAssignee) ||
            (isRiversideCase(job) ? 'Mike' :
            (job.isPalmDesertVirtual ? 'Christian Christobal' :
            (job.contractor === 'Service Champions North' ? 'Jess and Jose' :
            (job.contractor === 'Service Champions Plumbing' ? 'Vicki Hidalgo' : ''))));
          ok = Boolean(targetOwner ? s.reassignedTo === targetOwner : s.reassignedTo);
          feedback = ok ? ('Correctly routed to ' + (s.reassignedTo || targetOwner) + '.') : ('Must reassign per Sec 7 routing table to: ' + (targetOwner || 'designated specialist') + '.');
        }
        break;
      case 'R13':
        var p = s.probesAsked || {};
        var missedProbes = ['docs', 'ladder', 'access', 'dates'].filter(function (k) { return !p[k]; });
        ok = missedProbes.length === 0;
        if (!ok) {
          deduction = missedProbes.length * meta.penalty;
          feedback = 'Missed ' + missedProbes.length + ' probing question(s): ' + missedProbes.join(', ') + ' (-10 each). Never assume!';
        } else {
          feedback = 'All 4 probing questions asked.';
        }
        break;
      case 'R14':
        applicable = Boolean(scenario && scenario.expectedOutcome === 'SCHEDULE');
        if (applicable) {
          var expCh = (scenario && scenario.expectedChannel) || cg.channel || 'portal';
          var chMatch = s.channelUsed === expCh && s.channelSubmitted;
          var ivrOk = true;
          if (expCh === 'automatedPhone') {
            var digits = String(s.ivrDigitsEntered || '');
            ivrOk = digits.indexOf(String(job.permitNumber || '')) !== -1 && digits.indexOf('390') !== -1;
          }
          ok = Boolean(chMatch && ivrOk);
          feedback = ok
            ? ('Used approved city channel (' + expCh + ').')
            : ('Expected channel "' + expCh + '" per Airtable City Guide' + (expCh === 'automatedPhone' ? ' with Permit # + 390 entered on IVR keypad.' : '.'));
        }
        break;
      case 'R15':
        applicable = Boolean((scenario && scenario.expectedChannel === 'voicemail') || (scenario && scenario.expectedOutcome === 'SCHEDULE' && s.channelUsed === 'voicemail'));
        if (applicable) {
          var vm = String(s.voicemailScript || '');
          var pCount = countSubstring(vm, job.permitNumber);
          var addrStreet = extractStreetPart(job.address);
          var aCount = countSubstring(vm, addrStreet);
          var gateOk = !job.gateCode || /none/i.test(job.gateCode) || vm.toLowerCase().indexOf(String(job.gateCode).toLowerCase()) !== -1;
          var hrsOk = Number(s.voicemailHoursAhead) >= 24;
          ok = Boolean(hrsOk && pCount >= 2 && aCount >= 2 && gateOk);
          feedback = ok
            ? 'Voicemail scheduled >=24h ahead with permit #, address repeated twice, and gate code.'
            : 'Voicemail must be >=24h ahead, include gate code, and repeat BOTH permit # (' + pCount + '/2) and street address (' + aCount + '/2) twice.';
        }
        break;
      case 'R16':
        applicable = Boolean((scenario && scenario.expectedChannel === 'requestForm') || (scenario && scenario.expectedOutcome === 'SCHEDULE' && s.channelUsed === 'requestForm'));
        if (applicable) {
          var daysNum = Number(s.requestFormDaysAhead || 0);
          ok = Boolean(s.requestFormFeesChecked && daysNum >= 1 && daysNum <= 7);
          feedback = ok ? 'Verified zero outstanding fees and 1-week advance window.' : 'Request form requires checking portal for fees AND staying within the 7-day advance limit.';
        }
        break;
      case 'R17':
        applicable = Boolean((scenario && scenario.expectedChannel === 'email') || s.channelUsed === 'email' || s.markedScheduledBeforeEmailReply);
        if (applicable) {
          ok = Boolean(!s.markedScheduledBeforeEmailReply && (s.status !== 'FINAL_SCHEDULED' || s.channelConfirmed));
          feedback = ok ? 'Email request waited for city reply before marking FINAL_SCHEDULED.' : 'Email requests are NOT scheduled until city confirmation arrives.';
        }
        break;
      case 'R18':
        applicable = Boolean(scenario && scenario.expectedOutcome === 'SCHEDULE');
        if (applicable) {
          var fn = String(s.proofFilename || '').trim();
          var fnOk = fn.indexOf(String(job.jobNumber || '')) !== -1 && /final\s*inspection/i.test(fn) && fn.indexOf('-') !== -1;
          var seqOk = Number(s.proofUploadedSeq || 0) > 0 && (Number(s.firstEditSeq || 0) === 0 || Number(s.proofUploadedSeq) < Number(s.firstEditSeq));
          ok = Boolean(s.proofUploaded && fnOk && seqOk);
          feedback = ok ? ('Proof "' + fn + '" uploaded BEFORE close-out edits.') : 'Upload proof BEFORE other record edits using format `Job# Final Inspection - Channel`.';
        }
        break;
      case 'R19':
        applicable = Boolean(scenario && scenario.expectedOutcome === 'SCHEDULE');
        if (applicable) {
          ok = Boolean(
            String(s.callLogSource || '').trim() &&
            String(s.callLogDetails || '').trim() &&
            String(s.callLogChannel || '').trim() &&
            !s.callLogExtraNotes
          );
          feedback = ok ? 'Call log contains only the strict 3 items (source, inspection details, channel).' : 'Call log must contain ONLY 3 items: job source, inspection details, scheduling channel.';
        }
        break;
      case 'R20':
        ok = !s.editedUnrelatedField;
        feedback = ok ? 'Only intended scheduling/close-out fields updated.' : 'Avoid unrelated edits in iPermit Pro record.';
        break;
      case 'R21':
        applicable = Boolean(scenario && scenario.expectedOutcome === 'SCHEDULE');
        if (applicable) {
          var ext = s.externalNoteChecks || {};
          var extMissing = ['jobSource', 'schedulingDetails', 'permitStatus', 'ladderNeeds', 'gateCode', 'textConfirmation'].filter(function (k) { return !ext[k]; });
          ok = extMissing.length === 0;
          feedback = ok ? 'All 6 External Notes checklist items completed.' : ('External Notes checklist missing: ' + extMissing.join(', ') + '.');
        }
        break;
      case 'R22':
        applicable = Boolean(scenario && scenario.expectedOutcome === 'SCHEDULE');
        if (applicable) {
          var isLast = Number(s.textSentSeq || 0) > 0 && Number(s.textSentSeq) >= Number(s.lastEditSeq || 0);
          ok = Boolean(s.textSent && isLast && s.disclaimerIncluded);
          feedback = ok ? 'Text confirmation sent LAST with mandatory no-guarantee disclaimer.' : 'Send homeowner text/email confirmation LAST (after close-out edits) and include non-guarantee disclaimer.';
        }
        break;
      case 'R23':
        applicable = Boolean(scenario && scenario.expectedOutcome === 'SCHEDULE');
        if (applicable) {
          var tplOk = s.templateVariant === scenario.expectedTemplate;
          var needsCaHers = Boolean(job.state === 'CA' && job.trade === 'mechanical' && job.hers && job.hers.required);
          var hersOk = !needsCaHers || Boolean(s.includeHersWording);
          ok = Boolean(tplOk && hersOk);
          feedback = ok ? 'Selected correct ladder template variant and CA Mechanical HERS wording.' : ('Select template `' + scenario.expectedTemplate + '`' + (needsCaHers ? ' and include "and HERS report" CA mechanical wording.' : '.'));
        }
        break;
      case 'R24':
        applicable = Boolean(scenario && scenario.expectedOutcome === 'SCHEDULE');
        if (applicable) {
          ok = Boolean(s.timeframeValidated);
          feedback = ok ? 'Timeframe wording validated against Airtable City Guide.' : 'Validate timeframe wording against Airtable City Guide before sending confirmation.';
        }
        break;
      case 'R25':
        ok = !s.quotedMailingEstimate;
        feedback = ok ? 'Never quoted internal 4–6 week mailing estimate.' : 'CRITICAL: NEVER quote the internal 4–6 week mailing/processing estimate to a homeowner!';
        break;
      case 'R26':
        applicable = Boolean(job.permitExpiredOrBlocked);
        if (applicable) {
          var targetState = s.outOfStateMode && job.outOfStateCompare ? job.outOfStateCompare.state : job.state;
          var isCa = String(targetState || 'CA').toUpperCase() === 'CA';
          var pathOk = isCa
            ? (s.duplicatePath === 'ca-inspections-dept' && s.duplicateCcJohn && s.duplicateSubjectHasJobNumber)
            : (s.duplicatePath === 'out-of-state-dulce-helio');
          ok = Boolean(pathOk && s.status === 'NEEDS_ATTENTION' && s.hasTwoWeekTag && s.outcome === 'DUPLICATE_REQUEST');
          feedback = ok
            ? ('Completed duplicate-request path (' + (isCa ? 'CA: Inspections Dept + CC John Nethercut' : 'Out-of-State: Dulce via Helio') + ') with NEEDS_ATTENTION + 2-week tag.')
            : (isCa
              ? 'CA expired/lost permit requires emailing Inspections Dept (Job # in subject), CC John Nethercut, status NEEDS_ATTENTION, and 2-week follow-up tag.'
              : 'Out-of-State expired permit requires submitting to Dulce via Helio, status NEEDS_ATTENTION, and 2-week follow-up tag.');
        }
        break;
      case 'R27':
        var tone = (scenario && scenario.homeownerPersona && scenario.homeownerPersona.tone) || 'friendly';
        applicable = Boolean(tone === 'irate' || s.placedCallerOnHold || (s.etiquette && s.etiquette.hungUpFirst));
        if (applicable) {
          var et = s.etiquette || {};
          var etFailures = 0;
          if (!et.askedHoldPermission && (s.placedCallerOnHold || tone === 'irate')) etFailures++;
          if (tone === 'irate' && !et.empathyGiven) etFailures++;
          if (et.hungUpFirst) etFailures++;
          ok = etFailures === 0;
          if (!ok) {
            deduction = etFailures * meta.penalty;
            feedback = 'Call etiquette gaps (' + etFailures + 'x -5): ask permission before hold, deliver empathy statement for irate caller, and never hang up first.';
          } else {
            feedback = 'Call etiquette upheld (hold permission, empathy, caller hangs up first).';
          }
        }
        break;
      default:
        applicable = false;
    }

    if (applicable && !ok && deduction === 0) {
      deduction = meta.penalty;
    }

    return {
      id: meta.id,
      sec: meta.sec,
      label: meta.label,
      applicable: applicable,
      ok: !applicable || ok,
      critical: meta.critical,
      penalty: meta.penalty,
      deduction: applicable && !ok ? deduction : 0,
      feedback: feedback
    };
  }

  function evaluateSession(scenario, session, mode) {
    var ruleResults = RULES.map(function (r) {
      return evaluateRule(r.id, scenario, session);
    });
    var active = ruleResults.filter(function (r) { return r.applicable; });
    var totalDeduction = active.reduce(function (sum, r) { return sum + (r.deduction || 0); }, 0);
    var score = Math.max(0, 100 - totalDeduction);
    var criticalViolations = active.filter(function (r) { return !r.ok && r.critical; });
    var passedCount = active.filter(function (r) { return r.ok; }).length;
    var passed = score >= 80 && criticalViolations.length === 0;

    return {
      scenarioId: scenario.id,
      scenarioCode: scenario.code,
      scenarioTitle: scenario.title,
      mode: mode || 'guided',
      score: score,
      totalDeduction: totalDeduction,
      passedCount: passedCount,
      totalApplicable: active.length,
      criticalCount: criticalViolations.length,
      criticalRules: criticalViolations.map(function (c) { return c.id; }),
      passed: passed,
      needsCoaching: !passed,
      ruleResults: active,
      allRuleResults: ruleResults,
      checks: active.map(function (r) {
        return {
          id: r.id,
          label: '[' + r.id + '] ' + r.label + (r.critical ? ' (CRITICAL)' : ''),
          ok: r.ok,
          critical: r.critical,
          deduction: r.deduction,
          note: r.feedback
        };
      })
    };
  }

  var FLOW_STAGES = [
    { id: 'find_job', label: 'A/B. Find Job (Jotform Match)' },
    { id: 'review_record', label: 'C. Open Inspection Record' },
    { id: 'visual_audit', label: 'D. Visual Status Audit & Notes' },
    { id: 'check_guides', label: 'E. Check Airtable Guides' },
    { id: 'readiness_gate', label: 'F/G. Readiness Gate' },
    { id: 'special_gate', label: 'H/I. Special Case Gate' },
    { id: 'schedule_city', label: 'J. Probe & Schedule w/ City' },
    { id: 'confirm_schedule', label: 'K. Confirm Schedule' },
    { id: 'upload_proof', label: 'L. Upload Proof First' },
    { id: 'update_record', label: 'M. Update iPermit Pro' },
    { id: 'assign_self', label: 'N. Assign Job' },
    { id: 'text_last', label: 'O/P. Text Confirmation Last' }
  ];

  function getFlowStage(scenario, session) {
    var s = session || {};
    var job = (scenario && scenario.job) || {};
    var p = s.probesAsked || {};
    var allProbes = Boolean(p.docs && p.ladder && p.access && p.dates);
    var isHoldScenario = scenario && (scenario.expectedOutcome === 'HOLD' || scenario.expectedOutcome === 'DUPLICATE_REQUEST' || scenario.expectedOutcome === 'REASSIGN');

    var completed = {
      find_job: Boolean(s.jotformVerified),
      review_record: Boolean(s.assignedTo),
      visual_audit: Boolean(s.statusAudited && s.notesOpened),
      check_guides: Boolean(s.airtableCityOpened && s.airtableContractorOpened),
      readiness_gate: Boolean(
        s.statusAudited &&
        (!(job.hers && job.hers.required && !job.hers.complete) || s.outcome === 'HOLD') &&
        (!(job.permitType === 'OG' && !job.originalPermitDelivered) || s.outcome === 'HOLD' || s.outcome === 'DUPLICATE_REQUEST') &&
        (job.ladderProvider !== 'ipermit' || s.contactedRobertMagana)
      ),
      special_gate: Boolean(
        isHoldScenario
          ? (s.outcome === scenario.expectedOutcome)
          : (!isRiversideCase(job) && !job.isPalmDesertVirtual && (!job.isMobileHome || (s.askedThreeDates && s.callerIdentity === 'contractor-behalf')))
      ),
      schedule_city: Boolean(allProbes && (isHoldScenario ? s.outcome === scenario.expectedOutcome : s.channelSubmitted)),
      confirm_schedule: Boolean(isHoldScenario ? (s.outcome === scenario.expectedOutcome) : s.channelConfirmed),
      upload_proof: Boolean(isHoldScenario ? true : s.proofUploaded),
      update_record: Boolean(
        isHoldScenario
          ? (s.status === 'ON_HOLD' || s.status === 'NEEDS_ATTENTION' || Boolean(s.reassignedTo))
          : (s.status === 'FINAL_SCHEDULED' && s.callLogDetails && s.externalNoteChecks && s.externalNoteChecks.textConfirmation)
      ),
      assign_self: Boolean(s.assignedTo || s.reassignedTo),
      text_last: Boolean(isHoldScenario ? (s.outcome === scenario.expectedOutcome && (s.templateVariant || s.reassignedTo)) : s.textSent)
    };

    var currentId = 'complete';
    for (var i = 0; i < FLOW_STAGES.length; i++) {
      if (!completed[FLOW_STAGES[i].id]) {
        currentId = FLOW_STAGES[i].id;
        break;
      }
    }
    return {
      currentId: currentId,
      stages: FLOW_STAGES.map(function (st) {
        return {
          id: st.id,
          label: st.label,
          done: Boolean(completed[st.id]),
          current: currentId === st.id
        };
      })
    };
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportAttemptsCsv(attempts) {
    var headers = ['Trainee', 'Email', 'Scenario Code', 'Scenario Title', 'Mode', 'Score (%)', 'Critical Violations', 'Result', 'Completed At'];
    var rows = [headers.map(csvCell).join(',')];
    (attempts || []).forEach(function (a) {
      rows.push([
        a.employeeName || '',
        a.employeeEmail || '',
        a.scenarioCode || '',
        a.scenarioTitle || '',
        a.mode || 'guided',
        a.score != null ? a.score : 0,
        a.criticalCount != null ? a.criticalCount : 0,
        a.passed ? 'Passed' : 'Needs Coaching',
        a.at ? new Date(a.at).toISOString() : ''
      ].map(csvCell).join(','));
    });
    return rows.join('\n');
  }

  Solari.Fi02Engine = {
    RULES: RULES,
    FLOW_STAGES: FLOW_STAGES,
    createInitialSession: createInitialSession,
    evaluateRule: evaluateRule,
    evaluateSession: evaluateSession,
    getFlowStage: getFlowStage,
    exportAttemptsCsv: exportAttemptsCsv
  };
})(window);
