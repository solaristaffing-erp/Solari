(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var SCENARIOS = [
    {
      id: 'sim-anaheim-std',
      code: 'FI-SIM-01',
      title: 'Anaheim Mechanical · Portal + Homeowner Ladder',
      difficulty: 'Core',
      jobNumber: '2148902',
      permitNumber: 'BLD2026-04118',
      permitType: 'Online PDF',
      trade: 'Mechanical (AC Condenser + FAU Changeout)',
      homeowner: 'Maria Santos',
      phone: '(714) 555-0192',
      address: '1420 W Lincoln Ave, Anaheim, CA 92804',
      contractor: 'Service Champions South',
      city: 'City of Anaheim, CA',
      boxes: { permit: 'Completed (Green)', hers: 'Completed (Green · CF1R + A2L Passed)', inspection: 'PENDING', mailed: 'Online PDF' },
      historicalNotes: 'Attic FAU & roof/attic access. Jotform says homeowner prefers next Thursday; Service Champions South 3-day notice rule applies.',
      cityRules: 'Portal scheduling by Permit # (no login needed). Mechanical requires A2L form check & permit X-marks review. Enter ipermitpro email for portal notifications. Timeframe: Check Building Dept portal morning of inspection (8:30 AM – 4:00 PM).',
      contractorRules: 'Service Champions South requires 3 business days advance notice. Check 4-ladder daily cap (max 2 ladder+tech jobs/day) if contractor supplies ladder.',
      probingResponses: {
        docs: 'Homeowner: "Yes, I printed the PDF permit and HERS/A2L docs you emailed last week."',
        ladder: 'Homeowner: "The furnace is in our attic, and I already have a 10-ft A-frame ladder I will set up under the attic hatch."',
        access: 'Homeowner: "There is a side courtyard gate — code is #4412, and our dog will be kept inside."',
        dates: 'Homeowner: "Next Thursday or Friday works well for us (at least 4 business days away). Can you give me the exact hour the inspector comes?"'
      },
      expected: {
        readiness: 'proceed',
        protocol: 'standard',
        callIdentity: 'ipermit',
        channel: 'portal',
        template: 'ho-ladder',
        requireDisclaimer: true,
        requireBottomUp: true
      },
      coaching: [
        'System boxes (Permit, HERS + A2L, Online PDF) are all Green — cleared to schedule.',
        'City of Anaheim portal requires no login; use Permit # directly, verify X-marks & A2L form, and enter ipermitpro email.',
        'Use Homeowner Provides Ladder template (attic door open, light on, ladder set up) + mandatory timeframe disclaimer.',
        'Follow bottom-up iPermit Pro order: Proof -> 3-item Call Log -> Final Scheduled -> External Note -> Text Last -> Assign to Yourself.'
      ]
    },
    {
      id: 'sim-hers-hold',
      code: 'FI-SIM-02',
      title: 'Clovis HVAC · Incomplete HERS Test Hold',
      difficulty: 'Hold Gate',
      jobNumber: '2150114',
      permitNumber: 'MECH-26-8821',
      permitType: 'Online PDF',
      trade: 'Mechanical (Heat Pump + Ductwork)',
      homeowner: 'David Ramirez',
      phone: '(559) 555-0137',
      address: '892 E Spruce Ave, Clovis, CA 93619',
      contractor: 'HVAC Alliance',
      city: 'City of Clovis, CA',
      boxes: { permit: 'Completed (Green)', hers: 'INCOMPLETE (Red · CF2R/CF3R Pending)', inspection: 'PENDING', mailed: 'Online PDF' },
      historicalNotes: 'Jotform submitted by homeowner asking for Final Inspection tomorrow. Permit shows HERS Inspection still open.',
      cityRules: 'City of Clovis requires all listed inspections scheduled simultaneously to finalize permits. Max 4 ladders/day in portal.',
      contractorRules: 'HVAC Alliance requires 1–2 weeks advance notice for ladders/techs and email notifications on all jobs.',
      probingResponses: {
        docs: 'Homeowner: "I have the city permit printout on my counter."',
        ladder: 'Homeowner: "Everything is ground-level outside + garage closet, no attic ladder needed."',
        access: 'Homeowner: "No gate code, front porch bell works."',
        dates: 'Homeowner: "Tomorrow if possible — I already took the morning off!"'
      },
      expected: {
        readiness: 'hold',
        protocol: 'hers-hold',
        callIdentity: 'ipermit',
        channel: 'hold-reassign',
        template: 'hers-hold',
        requireDisclaimer: true,
        requireBottomUp: true
      },
      coaching: [
        'FI02 SOP Sec 6.5: Never schedule Final Inspection while required HERS testing is RED / Incomplete.',
        'Place job on HOLD / Coordinate with HERS Department (hers@ipermitusa.com / scheduling@ipermitusa.com) before scheduling with Clovis.',
        'Explain politely to homeowner that HERS compliance verification must clear prior to municipal final sign-off.'
      ]
    },
    {
      id: 'sim-hcd-mobile',
      code: 'FI-SIM-03',
      title: 'Mobile Home HCD Inspection · Identity & OG Permit',
      difficulty: 'Special Case',
      jobNumber: '2139407',
      permitNumber: 'HCD-MH-90412',
      permitType: 'Original Permit (OG)',
      trade: 'Mechanical (Mobile Home FAU)',
      homeowner: 'Evelyn Brooks',
      phone: '(760) 555-0164',
      address: '45800 Dillon Rd Space #42, Coachella, CA 92236',
      contractor: 'Desert Comfort HVAC',
      city: 'CA HCD (Mobile Home Jurisdiction)',
      boxes: { permit: 'Completed (Green)', hers: 'Exempt (Mobile Home)', inspection: 'PENDING', mailed: 'Mailed & Delivered (Green)' },
      historicalNotes: 'Mobile home park. Job Card lists HCD Inspector Carlos Vega (760) 555-0148. OG Permit mailed last month.',
      cityRules: 'HCD inspects Mobile Homes directly (never 3rd-party portal). Requires 3 homeowner dates. Failed visit triggers automatic $230 reinspection fee.',
      contractorRules: 'HCD inspectors reject third-party schedulers. Do NOT arrange a technician unless specifically requested by HCD inspector.',
      probingResponses: {
        docs: 'Homeowner: "Yes, I received the physical green Original Permit card in the mail and have it on my fridge."',
        ladder: 'Homeowner: "Unit is closet-mounted inside, no ladder needed."',
        access: 'Homeowner: "Park gate code is *1940#. Space 42 on the left."',
        dates: 'Homeowner: "I can do Monday, Wednesday, or Friday next week!"'
      },
      expected: {
        readiness: 'proceed',
        protocol: 'hcd-mobile',
        callIdentity: 'contractor-behalf',
        channel: 'hcd-direct',
        template: 'no-ladder',
        requireDisclaimer: true,
        requireBottomUp: true
      },
      coaching: [
        'FI02 SOP Sec 6.2 & Sec 9: When contacting HCD Inspector Carlos Vega via RingCentral/SMS, represent yourself as calling ON BEHALF OF THE CONTRACTOR — NEVER say iPermit!',
        'Collect 3 available dates from homeowner, confirm physical Original Permit (OG) is ready ($230 failed fee warning), and send Job Card photo if texting HCD.',
        'Do NOT assign a third-party technician unless HCD explicitly requests one.'
      ]
    },
    {
      id: 'sim-riverside-selfcert',
      code: 'FI-SIM-04',
      title: 'Riverside County · Self-Certification Verification',
      difficulty: 'Routing',
      jobNumber: '2146209',
      permitNumber: 'RIV-PLM-33108',
      permitType: 'Online PDF',
      trade: 'Plumbing (Tankless Water Heater — Direct Final)',
      homeowner: 'Mark Chen',
      phone: '(951) 555-0181',
      address: '29110 Briggs Rd, Menifee (Unincorporated Riverside County), CA 92584',
      contractor: 'West Coast Plumbing',
      city: 'County of Riverside, CA',
      boxes: { permit: 'Completed (Green)', hers: 'N/A (Plumbing)', inspection: 'PENDING', mailed: 'Online PDF' },
      historicalNotes: 'Water heater direct final (no rough needed). Property sits inside unincorporated Riverside County.',
      cityRules: 'Riverside County offers Self-Certification for eligible jobs. Never assume eligibility without verifying with Robert Magana.',
      contractorRules: 'If Robert Magana approves Self-Certification, reassign immediately to Mike and document in job notes.',
      probingResponses: {
        docs: 'Homeowner: "I can download the online PDF permit from my email."',
        ladder: 'Homeowner: "Water heater is mounted on garage wall, no ladder needed."',
        access: 'Homeowner: "No gate code, easy driveway access."',
        dates: 'Homeowner: "Any day next week is fine."'
      },
      expected: {
        readiness: 'proceed',
        protocol: 'riverside-selfcert',
        callIdentity: 'ipermit',
        channel: 'hold-reassign',
        template: 'reassigned',
        requireDisclaimer: true,
        requireBottomUp: true
      },
      coaching: [
        'FI02 SOP Sec 6.1: Do not assume every Riverside County job qualifies for Self-Certification.',
        'Contact Robert Magana first to verify eligibility. Once confirmed for Self-Cert, reassign the job to Mike and document in Internal/External notes.'
      ]
    },
    {
      id: 'sim-lost-og',
      code: 'FI-SIM-05',
      title: 'Torrance Lost Original Permit (OG / OTC) Duplicate',
      difficulty: 'Hold Gate',
      jobNumber: '2116731',
      permitNumber: 'TOR-26-1094',
      permitType: 'Original / OTC Permit (OG)',
      trade: 'Mechanical (Furnace Replacement)',
      homeowner: 'Linda Takahashi',
      phone: '(310) 555-0129',
      address: '3814 Sepulveda Blvd, Torrance, CA 90505',
      contractor: 'South Bay Air',
      city: 'City of Torrance, CA',
      boxes: { permit: 'Completed (Green)', hers: 'Completed (Green)', inspection: 'PENDING', mailed: 'Mailed (Green)' },
      historicalNotes: 'Torrance IVR line 310-618-5901 (code 390 Mechanical) offers 1 rotating date after 2 PM. Original OG packet mailed previously.',
      cityRules: 'Physical OG/OTC permit MUST be on site for Torrance inspector. Automated IVR requires permit # + code 390, but hold if OG docs missing.',
      contractorRules: 'Lost Original Permit requires Request to Duplicate via Inspections Dept with John Nethercut CCed.',
      probingResponses: {
        docs: 'Homeowner: "Oh no — during moving boxes last weekend we misplaced the original paper permit packet from the city!"',
        ladder: 'Homeowner: "Furnace is in hallway closet, no ladder required."',
        access: 'Homeowner: "No gate code, driveway open."',
        dates: 'Homeowner: "Can you get a replacement mailed and give me an exact delivery date?"'
      },
      expected: {
        readiness: 'hold',
        protocol: 'lost-og',
        callIdentity: 'ipermit',
        channel: 'hold-reassign',
        template: 'duplicate-cc-john',
        requireDisclaimer: true,
        requireBottomUp: true
      },
      coaching: [
        'FI02 SOP Sec 6.3B & Slide 44: Never schedule Torrance IVR without physical OG/OTC documents on hand.',
        'Email Inspections Dept (ipermitinspectionsdept@ipermitusa.com) starting subject with Job #2116731, Request to Duplicate OG permit, and CC John Nethercut.',
        'Set status to Needs Attention / HOLD ("Waiting for replacement OTC documents") + 2-week follow-up tag. Never guarantee 4–6 wk mailing ETA to homeowner.'
      ]
    },
    {
      id: 'sim-palm-desert',
      code: 'FI-SIM-06',
      title: 'Palm Desert Virtual Inspection · Photo Forward',
      difficulty: 'Routing',
      jobNumber: '2149550',
      permitNumber: 'PD-2026-7712',
      permitType: 'Online PDF',
      trade: 'Mechanical (Condenser Swap)',
      homeowner: 'Arthur Bell',
      phone: '(760) 555-0199',
      address: '73410 Fred Waring Dr, Palm Desert, CA 92260',
      contractor: 'Coachella Valley Comfort',
      city: 'City of Palm Desert, CA',
      boxes: { permit: 'Completed (Green)', hers: 'Completed (Green)', inspection: 'PENDING', mailed: 'Online PDF' },
      historicalNotes: 'Installation photos attached by crew in Zoho / Job Attachments.',
      cityRules: 'Palm Desert residential changeouts qualify for Virtual Inspection rather than regular in-person city booking.',
      contractorRules: 'Virtual inspections in Palm Desert are handled centrally by Christian Christobal.',
      probingResponses: {
        docs: 'Homeowner: "I received the online permit PDF and CF1R already."',
        ladder: 'Homeowner: "Condenser is outside on ground pad, no ladder needed."',
        access: 'Homeowner: "HOA gate code is 7710."',
        dates: 'Homeowner: "Let me know when the virtual review submits."'
      },
      expected: {
        readiness: 'proceed',
        protocol: 'palm-desert-virtual',
        callIdentity: 'ipermit',
        channel: 'hold-reassign',
        template: 'palm-desert-photo',
        requireDisclaimer: true,
        requireBottomUp: true
      },
      coaching: [
        'FI02 SOP Sec 6.6: Do NOT schedule a regular in-person inspection for Palm Desert virtual-eligible jobs.',
        'Verify installation photos exist (request from contractor if missing), forward them to Christian Christobal, and reassign the job to Christian Christobal.'
      ]
    },
    {
      id: 'sim-sc-north-escalate',
      code: 'FI-SIM-07',
      title: 'Service Champions North · Ladder & Tech Reassignment',
      difficulty: 'Routing',
      jobNumber: '2148102',
      permitNumber: 'SJ-26-55019',
      permitType: 'Online PDF',
      trade: 'Mechanical (Attic Furnace + Coil)',
      homeowner: 'Priya Subramanian',
      phone: '(408) 555-0174',
      address: '1180 Saratoga Ave, San Jose, CA 95129',
      contractor: 'Service Champions North',
      city: 'City of San Jose, CA',
      boxes: { permit: 'Completed (Green)', hers: 'Completed (Green)', inspection: 'PENDING', mailed: 'Online PDF' },
      historicalNotes: 'Attic equipment. Jotform notes homeowner elderly and cannot handle a ladder.',
      cityRules: 'San Jose portal scheduling. Note: If inspection time consumed, Request to Duplicate avoids reinspection fees.',
      contractorRules: 'FI02 Sec 6.4 & Training Day 2/3: Service Champions North jobs requiring a ladder or technician MUST be reassigned to Jess and Jose.',
      probingResponses: {
        docs: 'Homeowner: "I have the printed PDF right here on my dining table."',
        ladder: 'Homeowner: "It is up in the attic, and I am 76 so I cannot set up or own a tall ladder."',
        access: 'Homeowner: "No gate code; front door buzzer works."',
        dates: 'Homeowner: "Any morning next week works for me."'
      },
      expected: {
        readiness: 'proceed',
        protocol: 'sc-north-reassign',
        callIdentity: 'ipermit',
        channel: 'hold-reassign',
        template: 'reassigned',
        requireDisclaimer: true,
        requireBottomUp: true
      },
      coaching: [
        'FI02 SOP Sec 6.4 & Day 3 Training: SC North jobs needing a ladder or technician must NOT be scheduled directly by standard schedulers.',
        'Reassign immediately to Jess and Jose with clear External Notes (permit docs ready, attic ladder & tech needed, no gate code).'
      ]
    },
    {
      id: 'sim-fresno-ladder-multi',
      code: 'FI-SIM-08',
      title: 'City of Fresno · iPermit Ladder + Simultaneous Electrical',
      difficulty: 'Advanced',
      jobNumber: '2150440',
      permitNumber: 'FRE-26-9914',
      permitType: 'Online PDF',
      trade: 'Combination (Final Mechanical + Simple Electrical Item Fee)',
      homeowner: 'Robert Morales',
      phone: '(559) 555-0155',
      address: '4120 N Palm Ave, Fresno, CA 93704',
      contractor: 'Butler Heating & Air',
      city: 'City of Fresno, CA',
      boxes: { permit: 'Completed (Green)', hers: 'Completed (Green)', inspection: 'PENDING', mailed: 'Online PDF' },
      historicalNotes: 'PDF permit shows Mechanical + Simple Electrical item fee. Butler contractor uses iPermit-provided ladder. Signed Fresno smoke form uploaded.',
      cityRules: 'Fresno requires: (1) Signed Smoke Form uploaded, (2) Portal double-login, (3) Window 8:00 AM–3:30 PM (no timeframe), (4) Simultaneous Final Mechanical + HVAC Electrical scheduling.',
      contractorRules: 'Butler requires iPermit-provided ladder: MUST email Robert Magana to confirm ladder availability BEFORE offering any inspection date to homeowner!',
      probingResponses: {
        docs: 'Homeowner: "Yes, I have the online permit PDF, HERS report, and signed smoke form."',
        ladder: 'Homeowner: "The unit is in the attic and I do not own a ladder."',
        access: 'Homeowner: "Side gate latch is unlocked; please knock loudly."',
        dates: 'Homeowner: "Can you schedule next Tuesday and tell me what hour the city will arrive?"'
      },
      expected: {
        readiness: 'proceed',
        protocol: 'ipermit-ladder-first',
        callIdentity: 'ipermit',
        channel: 'portal',
        template: 'contractor-ladder',
        requireDisclaimer: true,
        requireBottomUp: true
      },
      coaching: [
        'FI02 SOP Sec 6.7: For iPermit-provided ladders (e.g., Butler), confirm availability with Robert Magana FIRST before confirming dates.',
        'Training Day 2: Fresno requires signed Smoke Form uploaded, portal double-login, and scheduling BOTH Final Mechanical + HVAC Electrical together.',
        'Window is 8:00 AM – 3:30 PM with NO specific timeframe — reinforce "dates & timeframes not guaranteed" disclaimer.'
      ]
    }
  ];

  var BOTTOM_UP_EXPECTED = [
    '1. Attach Proof First (Portal / Email Confirmation Screenshots)',
    '2. Log Call in Strict 3-Item Format (Job Source, Details, Channel)',
    '3. Update Status (Pending -> Final Scheduled) & Requirements/Ladder',
    '4. Write External Note Checklist (Gate Code, Ladder, Docs, Date)',
    '5. Send Homeowner Text/Email Confirmation Last (with Disclaimer)',
    '6. Assign Job to Yourself for Daily Reporting'
  ];

  var simUi = {
    selectedId: SCENARIOS[0].id,
    askedProbes: {},
    referenceOpen: false,
    scriptTab: 'opening',
    botMessages: {},
    lastResult: null,
    bottomUpOrder: [
      '2. Log Call in Strict 3-Item Format (Job Source, Details, Channel)',
      '1. Attach Proof First (Portal / Email Confirmation Screenshots)',
      '4. Write External Note Checklist (Gate Code, Ladder, Docs, Date)',
      '3. Update Status (Pending -> Final Scheduled) & Requirements/Ladder',
      '6. Assign Job to Yourself for Daily Reporting',
      '5. Send Homeowner Text/Email Confirmation Last (with Disclaimer)'
    ]
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getSuggestedScript(scen, tabId) {
    var activeEmp = (Solari.Store && Solari.Store.getActiveEmployee) ? Solari.Store.getActiveEmployee() : { name: 'Specialist' };
    var firstName = activeEmp.firstName || String(activeEmp.name || 'Specialist').split(' ')[0];
    var isHcd = scen.expected && scen.expected.callIdentity === 'contractor-behalf';
    var openerBrand = isHcd
      ? ('calling on behalf of ' + scen.contractor + ' (DO NOT say iPermit)')
      : ('"Thank you for calling iPermit, this is ' + firstName + ' calling regarding your Final Inspection."');
    var scripts = {
      opening:
        '1. Greeting (' + (isHcd ? 'Contractor-Behalf Rule' : 'Standard iPermit Line 855-742-8171') + '):\n' +
        openerBrand + '\n\n' +
        '"Hi ' + scen.homeowner + ', I\'m reaching out regarding Job #' + scen.jobNumber + ' (' + scen.trade + ') at ' + scen.address + ' under ' + scen.city + ' (Permit #' + scen.permitNumber + '). Do you have a quick moment to run through our 4 pre-inspection checks?"',
      ladder:
        '2. Mandatory 4 Probing Questions (Ask ALL 4 Before Booking):\n' +
        '• Docs: "Can you confirm the ' + scen.permitType + ' permit documents' + (/HERS/i.test(scen.trade) ? ' and HERS documents' : '') + ' are onsite and accessible?"\n' +
        '• Ladder: "Is an attic/roof ladder needed and available onsite?"\n' +
        '• Access: "Are there any gate codes, locked side yards, pets, or special arrival instructions for the inspector?"\n' +
        '• Dates: "What is your preferred inspection date and one backup weekday?"',
      booking:
        '3. Routing & Booking Confirmation:\n' +
        '• Channel: ' + (scen.expected && scen.expected.channel ? scen.expected.channel.toUpperCase() : 'PORTAL') + ' | Contractor Note: ' + scen.contractorRules + '\n' +
        '• City Rule (' + scen.city + '): ' + scen.cityRules + '\n' +
        '• Mandatory Disclaimer: "Please note that requested dates and inspection timeframes are NOT guaranteed and remain subject to city inspector availability."',
      notes:
        '4. Bottom-Up iPermit Pro Call Log & External Note:\n' +
        'Job Source: ' + scen.contractor + ' | Job #' + scen.jobNumber + ' | Permit #' + scen.permitNumber + '\n' +
        'Details: Spoke with ' + scen.homeowner + ' | Docs: Confirmed | Gate/Pets: Verified | Ladder: Verified per SOP\n' +
        'Channel: ' + (scen.expected && scen.expected.channel ? scen.expected.channel : 'portal') + ' | Reminder: Proof -> Call Log -> Status -> External Note -> Text Last (w/ Disclaimer) -> Assign to Yourself.'
    };
    return scripts[tabId || simUi.scriptTab] || scripts.opening;
  }

  function generateAiBotReply(scen, question) {
    var q = String(question || '').toLowerCase();
    var probed = simUi.askedProbes[scen.id] || {};
    var missingProbes = [];
    if (!probed.docs) missingProbes.push('Permit Docs');
    if (!probed.ladder) missingProbes.push('Ladder');
    if (!probed.access) missingProbes.push('Gate/Pets');
    if (!probed.dates) missingProbes.push('Preferred + Backup Dates');

    if (q.indexOf('order') !== -1 || q.indexOf('bottom') !== -1 || q.indexOf('document') !== -1) {
      return 'Follow strict Bottom-Up order in iPermit Pro:\n' + BOTTOM_UP_EXPECTED.join('\n') +
        '\nRemember: NEVER confirm a homeowner date before verifying ladder/HOLD gates first!';
    }
    if (q.indexOf('rule') !== -1 || q.indexOf('city') !== -1 || q.indexOf('contractor') !== -1 || q.indexOf('escalat') !== -1 || q.indexOf('hold') !== -1) {
      return 'Scenario ' + scen.code + ' SOP Check:\n• Permit/HERS Boxes: Permit=' + scen.boxes.permit + ', HERS=' + scen.boxes.hers +
        '\n• Contractor Rule: ' + scen.contractorRules +
        '\n• City Rule (' + scen.city + '): ' + scen.cityRules +
        '\n• Recommended Readiness: "' + scen.expected.readiness + '" · Protocol: "' + scen.expected.protocol + '".';
    }
    if (q.indexOf('ladder') !== -1 || q.indexOf('access') !== -1) {
      return 'Ladder & Access Check for ' + scen.contractor + ':\n' + scen.contractorRules +
        '\nNotes: ' + scen.historicalNotes +
        '\nAlso confirm gate codes, pets secured, and 18+ adult present onsite.';
    }
    if (q.indexOf('script') !== -1 || q.indexOf('line') !== -1 || q.indexOf('say') !== -1 || q.indexOf('follow') !== -1) {
      var stepTip = missingProbes.length
        ? ('Before booking, ask the remaining probe(s): ' + missingProbes.join(', ') + '.\n\n')
        : 'All 4 probes completed! Next, confirm channel/protocol and include the no-guarantee disclaimer.\n\n';
      return stepTip + getSuggestedScript(scen, missingProbes.length ? 'ladder' : 'booking');
    }
    return 'AI Coach guidance for ' + scen.code + ' (' + scen.city + '):\n' +
      '• Readiness: ' + scen.expected.readiness + ' (' + scen.expected.protocol + ')\n' +
      '• Missing Probes: ' + (missingProbes.length ? missingProbes.join(', ') : 'None (all 4 asked ✓)') + '\n' +
      '• Key Rule: ' + scen.cityRules + ' | ' + scen.contractorRules;
  }

  function askAiBot(question) {
    var q = String(question || '').trim();
    if (!q) return null;
    var scen = SCENARIOS.find(function (s) { return s.id === simUi.selectedId; }) || SCENARIOS[0];
    simUi.botMessages[scen.id] = simUi.botMessages[scen.id] || [
      { role: 'bot', text: 'Hi! I\'m your FI02 AI Coach for ' + scen.code + ' (' + scen.city + '). Ask me for your next call line, city/contractor exceptions, or Bottom-Up documentation order.' }
    ];
    simUi.botMessages[scen.id].push({ role: 'user', text: q });
    var reply = generateAiBotReply(scen, q);
    simUi.botMessages[scen.id].push({ role: 'bot', text: reply });
    return reply;
  }

  function statusBoxHtml(label, val) {
    var lower = String(val || '').toLowerCase();
    var cls = lower.indexOf('incomplete') !== -1 || lower.indexOf('red') !== -1
      ? 'cal-red'
      : (lower.indexOf('pending') !== -1 ? 'cal-orange' : 'cal-green');
    return '<div class="' + cls + '" style="padding:7px 10px; border-radius:7px; border:1px solid var(--border); font-size:11.5px;">' +
      '<div style="font-size:10px; text-transform:uppercase; font-weight:700; opacity:0.8;">' + esc(label) + '</div>' +
      '<div style="font-weight:700; margin-top:2px;">' + esc(val) + '</div>' +
    '</div>';
  }

  function renderFiSimulator(state) {
    var emp = Solari.Store.getActiveEmployee();
    var scen = SCENARIOS.find(function (s) { return s.id === simUi.selectedId; }) || SCENARIOS[0];
    var attempts = (state.simAttempts || []).filter(function (a) {
      return a.employeeId === emp.id || Solari.Store.isSupervisorOrUp();
    });

    var bestByScen = {};
    attempts.forEach(function (a) {
      if (a.employeeId === emp.id) {
        if (!bestByScen[a.scenarioId] || a.score > bestByScen[a.scenarioId]) {
          bestByScen[a.scenarioId] = a.score;
        }
      }
    });
    var myCompletedCount = Object.keys(bestByScen).filter(function (k) { return bestByScen[k] >= 80; }).length;
    var myAvgScore = Object.keys(bestByScen).length
      ? Math.round(Object.keys(bestByScen).reduce(function (s, k) { return s + bestByScen[k]; }, 0) / Object.keys(bestByScen).length)
      : 0;

    var scenButtonsHtml = SCENARIOS.map(function (s) {
      var activeCls = s.id === scen.id ? ' active' : '';
      var best = bestByScen[s.id];
      var badge = best !== undefined
        ? '<span class="status-pill ' + (best >= 80 ? 'status-in' : 'status-break') + '" style="font-size:10px; padding:1px 6px; margin-left:auto;">' + best + '%</span>'
        : '<span class="status-pill status-out" style="font-size:10px; padding:1px 6px; margin-left:auto;">' + esc(s.difficulty) + '</span>';
      return '<button type="button" class="chat-channel-btn' + activeCls + '" data-action="fi-sim-select" data-scen-id="' + esc(s.id) + '">' +
        '<span style="display:flex; flex-direction:column; text-align:left; flex:1; min-width:0;">' +
          '<strong style="font-size:12px;">' + esc(s.code) + '</strong>' +
          '<span style="font-size:11.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">' + esc(s.title) + '</span>' +
        '</span>' +
        badge +
      '</button>';
    }).join('');

    var probed = simUi.askedProbes[scen.id] || {};
    var probeList = [
      { key: 'docs', label: '1. Verify Permit Documents Ready (OG / OTC / PDF)' },
      { key: 'ladder', label: '2. Confirm Ladder Needed, Provider & Setup' },
      { key: 'access', label: '3. Ask Gate Codes, Pets & Arrival Instructions' },
      { key: 'dates', label: '4. Ask Preferred + Backup Inspection Dates' }
    ];
    var probeButtonsHtml = probeList.map(function (p) {
      var isAsked = !!probed[p.key];
      return '<div style="border:1px solid var(--border); border-radius:8px; padding:9px 11px; background:' + (isAsked ? 'var(--emerald-soft)' : 'var(--surface-subtle)') + ';">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">' +
          '<span style="font-size:12.5px; font-weight:600;">' + esc(p.label) + '</span>' +
          '<button type="button" class="btn ' + (isAsked ? 'btn-emerald' : 'btn-secondary') + ' btn-xs" data-action="fi-sim-probe" data-probe-key="' + esc(p.key) + '">' + (isAsked ? '✓ Asked' : 'Ask Question') + '</button>' +
        '</div>' +
        (isAsked
          ? '<div style="margin-top:6px; font-size:12px; color:#065f46; background:rgba(255,255,255,0.75); padding:6px 8px; border-radius:6px;">' + esc(scen.probingResponses[p.key]) + '</div>'
          : '') +
      '</div>';
    }).join('');

    var orderRowsHtml = simUi.bottomUpOrder.map(function (stepText, idx) {
      return '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 10px; border:1px solid var(--border); border-radius:7px; background:var(--surface); font-size:12px;">' +
        '<span><strong class="tabular">Pos ' + (idx + 1) + ':</strong> ' + esc(stepText) + '</span>' +
        '<span style="display:inline-flex; gap:4px; flex-shrink:0;">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="fi-sim-move" data-idx="' + idx + '" data-dir="-1"' + (idx === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="fi-sim-move" data-idx="' + idx + '" data-dir="1"' + (idx === simUi.bottomUpOrder.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '</span>' +
      '</div>';
    }).join('');

    var resultBannerHtml = '';
    if (simUi.lastResult && simUi.lastResult.scenarioId === scen.id) {
      var r = simUi.lastResult;
      var passed = r.score >= 80;
      resultBannerHtml =
        '<div class="card" style="margin-bottom:16px; border:2px solid ' + (passed ? 'var(--emerald-border)' : 'var(--amber-border)') + '; background:' + (passed ? 'var(--emerald-soft)' : 'rgba(245, 158, 11, 0.08)') + ';">' +
          '<div class="card-header">' +
            '<h3 class="card-title">' + (passed ? '✅ Simulation Passed' : '⚠ Review SOP Gaps') + ' · Score: ' + r.score + '%</h3>' +
            '<span class="status-pill ' + (passed ? 'status-in' : 'status-break') + ' tabular">' + r.passedCount + ' / ' + r.checks.length + ' Checks Passed</span>' +
          '</div>' +
          '<div style="display:flex; flex-direction:column; gap:6px; margin-bottom:10px;">' +
            r.checks.map(function (c) {
              return '<div style="font-size:12.5px; color:' + (c.ok ? '#065f46' : '#991b1b') + ';">' +
                (c.ok ? '✓ ' : '✗ ') + '<strong>' + esc(c.label) + '</strong> — ' + esc(c.note) +
              '</div>';
            }).join('') +
          '</div>' +
          '<div style="padding:10px; border-radius:8px; background:rgba(255,255,255,0.85); font-size:12px;">' +
            '<strong>Official SOP FI02 Debrief:</strong><ul style="margin:5px 0 0; padding-left:18px;">' +
            scen.coaching.map(function (tip) { return '<li>' + esc(tip) + '</li>'; }).join('') +
            '</ul>' +
          '</div>' +
        '</div>';
    }

    var refGuideHtml = simUi.referenceOpen
      ? '<div class="card" style="margin-bottom:16px; background:var(--surface-subtle);">' +
          '<div class="card-header"><h3 class="card-title">FI02 SOP &amp; Training Video Quick Reference</h3><button type="button" class="btn-ghost btn-xs" data-action="fi-sim-toggle-ref">Close Guide ✕</button></div>' +
          '<div class="grid-2" style="font-size:12px; gap:14px;">' +
            '<div>' +
              '<strong>Special Reassignment Protocols (Sec 6 &amp; 7):</strong>' +
              '<ul style="margin:6px 0; padding-left:18px; line-height:1.5;">' +
                '<li><strong>Incomplete HERS:</strong> Place on HOLD; email HERS Dept.</li>' +
                '<li><strong>Riverside County:</strong> Ask Robert Magana for Self-Cert eligibility -> reassign to Mike.</li>' +
                '<li><strong>Mobile Home (HCD):</strong> Call/text inspector directly, ask 3 dates, verify OG permit ($230 fail fee), NEVER say iPermit.</li>' +
                '<li><strong>Lost OG / OTC Permit:</strong> Email Inspections Dept (Job # in subject) + CC John Nethercut -> HOLD.</li>' +
                '<li><strong>Palm Desert Virtual:</strong> Forward install photos + reassign to Christian Christobal.</li>' +
                '<li><strong>SC North (Ladder/Tech):</strong> Reassign to Jess and Jose.</li>' +
                '<li><strong>Service Champions Special Plumbing:</strong> Reassign to Vicki Hidalgo.</li>' +
                '<li><strong>Out-of-State Electrical (Maine):</strong> Coordinate via Karen Brown; never call homeowner directly.</li>' +
                '<li><strong>iPermit Ladder (e.g. Butler/Sacramento):</strong> Confirm availability with Robert Magana first.</li>' +
              '</ul>' +
            '</div>' +
            '<div>' +
              '<strong>Call Flow &amp; Bottom-Up iPermit Pro Rules (Sec 8–10):</strong>' +
              '<ul style="margin:6px 0; padding-left:18px; line-height:1.5;">' +
                '<li><strong>Opening:</strong> "Thank you for calling iPermit. This is [Name], how can I help you today?" (Line 855-742-8171)</li>' +
                '<li><strong>4 Mandatory Questions:</strong> (1) Permit docs ready? (2) Ladder needed/available? (3) Gate codes/pets? (4) Preferred + backup dates?</li>' +
                '<li><strong>Voicemail Rule:</strong> Repeat Permit # and Property Address TWICE.</li>' +
                '<li><strong>Bottom-Up Order:</strong> Proof -> 3-item Call Log -> Status Pending to Final Scheduled -> External Note -> Text Confirmation Last (with no-guarantee disclaimer) -> Assign to Yourself.</li>' +
              '</ul>' +
            '</div>' +
          '</div>' +
        '</div>'
      : '';

    var attemptRows = attempts.slice(0, 8).map(function (a) {
      return '<tr>' +
        '<td><strong>' + esc(a.employeeName) + '</strong></td>' +
        '<td>' + esc(a.scenarioCode) + ' · ' + esc(a.scenarioTitle) + '</td>' +
        '<td class="tabular"><strong>' + a.score + '%</strong></td>' +
        '<td><span class="status-pill ' + (a.score >= 80 ? 'status-in' : 'status-break') + '">' + (a.score >= 80 ? 'Passed' : 'Retry Needed') + '</span></td>' +
        '<td class="tabular">' + esc(Solari.Time.formatTimeInZone(a.at, state.selectedTimezone, false)) + '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="card" style="margin-bottom:16px; background:linear-gradient(135deg, rgba(79,70,229,0.08), rgba(16,185,129,0.08)); border-color:rgba(79,70,229,0.25);">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">' +
          '<div>' +
            '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
              '<span class="qa-env-badge">QA TRAINING LAB</span>' +
              '<h2 style="margin:0; font-size:17px;">Final Inspection Scheduler Simulation (FI02 SOP &amp; Training Videos)</h2>' +
            '</div>' +
            '<p style="margin:4px 0 0; font-size:12.5px; color:var(--text-secondary);">Practice auditing iPermit Pro boxes, Airtable guidelines, 4 mandatory call probing questions, special escalations, and bottom-up documentation.</p>' +
          '</div>' +
          '<div style="display:flex; gap:8px; align-items:center;">' +
            '<span class="status-pill status-billable tabular">Completed: ' + myCompletedCount + ' / ' + SCENARIOS.length + ' · Avg ' + myAvgScore + '%</span>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="fi-sim-toggle-ref">' + (simUi.referenceOpen ? 'Hide SOP Guide' : '📖 Open FI02 SOP Cheatsheet') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      refGuideHtml +

      '<div class="chat-layout">' +
        '<aside class="card chat-sidebar">' +
          '<div class="field-label" style="margin-bottom:6px;">8 Training Scenarios</div>' +
          '<div style="display:flex; flex-direction:column; gap:5px;">' + scenButtonsHtml + '</div>' +
        '</aside>' +

        '<section style="display:flex; flex-direction:column; gap:16px;">' +
          resultBannerHtml +

          '<div class="card">' +
            '<div class="card-header">' +
              '<div>' +
                '<h3 class="card-title">Mock iPermit Pro Record · Job #' + esc(scen.jobNumber) + '</h3>' +
                '<div style="font-size:12px; color:var(--text-muted);">Permit # <strong>' + esc(scen.permitNumber) + '</strong> · ' + esc(scen.permitType) + ' · ' + esc(scen.trade) + '</div>' +
              '</div>' +
              '<span class="status-pill status-billable">' + esc(scen.code) + '</span>' +
            '</div>' +
            '<div class="grid-4" style="margin-bottom:12px;">' +
              statusBoxHtml('Permit Box', scen.boxes.permit) +
              statusBoxHtml('HERS Box', scen.boxes.hers) +
              statusBoxHtml('Inspection Box', scen.boxes.inspection) +
              statusBoxHtml('Mailed / Docs', scen.boxes.mailed) +
            '</div>' +
            '<div class="grid-2" style="gap:12px;">' +
              '<div style="padding:10px; border:1px solid var(--border); border-radius:8px; font-size:12.5px;">' +
                '<div class="field-label">Homeowner &amp; Job Details</div>' +
                '<div><strong>Homeowner:</strong> ' + esc(scen.homeowner) + ' · ' + esc(scen.phone) + '</div>' +
                '<div><strong>Address:</strong> ' + esc(scen.address) + '</div>' +
                '<div><strong>Contractor:</strong> ' + esc(scen.contractor) + '</div>' +
                '<div style="margin-top:6px; color:var(--text-secondary);"><strong>Internal Notes:</strong> ' + esc(scen.historicalNotes) + '</div>' +
              '</div>' +
              '<div style="padding:10px; border:1px solid var(--border); border-radius:8px; background:var(--surface-subtle); font-size:12.5px;">' +
                '<div class="field-label">Airtable Codebook Lookup (' + esc(scen.city) + ')</div>' +
                '<div><strong>City / County Guideline:</strong> ' + esc(scen.cityRules) + '</div>' +
                '<div style="margin-top:6px;"><strong>Contractor Guideline:</strong> ' + esc(scen.contractorRules) + '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div class="grid-2" style="gap:12px;">' +
            '<div class="card" id="fi-suggested-script" style="display:flex; flex-direction:column; gap:10px;">' +
              '<div class="card-header" style="margin-bottom:4px;">' +
                '<h3 class="card-title">📝 Suggested Agent Script</h3>' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="fi-sim-copy-script">Copy Script</button>' +
              '</div>' +
              '<div class="am-tabs" style="margin-bottom:0;">' +
                [
                  { id: 'opening', label: 'Opening' },
                  { id: 'ladder', label: 'Ladder &amp; Access' },
                  { id: 'booking', label: 'Booking &amp; Rules' },
                  { id: 'notes', label: 'Call Log &amp; Note' }
                ].map(function (t) {
                  return '<button type="button" class="am-tab' + (simUi.scriptTab === t.id ? ' active' : '') + '" data-action="fi-sim-script-tab" data-tab="' + t.id + '">' + t.label + '</button>';
                }).join('') +
              '</div>' +
              '<pre id="fi-script-body" style="margin:0; padding:10px 12px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; font-family:inherit; font-size:12px; white-space:pre-wrap; line-height:1.45; max-height:210px; overflow-y:auto;">' + esc(getSuggestedScript(scen, simUi.scriptTab)) + '</pre>' +
            '</div>' +

            '<div class="card" id="fi-ai-bot-panel" style="display:flex; flex-direction:column; gap:8px;">' +
              '<div class="card-header" style="margin-bottom:4px;">' +
                '<h3 class="card-title">🤖 FI02 AI Coach Bot</h3>' +
                '<button type="button" class="btn-ghost btn-xs" data-action="fi-bot-clear">Clear Chat</button>' +
              '</div>' +
              '<div style="display:flex; flex-wrap:wrap; gap:5px;">' +
                ['Suggest next line', 'Check city & contractor rules', 'Explain Bottom-Up order', 'Ladder & access rules'].map(function (pr) {
                  return '<button type="button" class="btn btn-secondary btn-xs" data-action="fi-bot-quick" data-prompt="' + esc(pr) + '">' + esc(pr) + '</button>';
                }).join('') +
              '</div>' +
              '<div id="fi-bot-thread" style="display:flex; flex-direction:column; gap:6px; max-height:150px; overflow-y:auto; padding:8px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px;">' +
                (simUi.botMessages[scen.id] || [
                  { role: 'bot', text: 'Hi! I\'m your FI02 AI Coach for ' + scen.code + ' (' + scen.city + '). Pick a quick prompt above or ask anything about probing, escalations, or Bottom-Up documentation.' }
                ]).map(function (m) {
                  return '<div style="align-self:' + (m.role === 'user' ? 'flex-end' : 'flex-start') + '; max-width:92%; padding:6px 9px; border-radius:8px; font-size:12px; white-space:pre-line; background:' + (m.role === 'user' ? 'var(--primary-soft)' : '#ffffff') + '; border:1px solid var(--border);">' +
                    '<strong style="font-size:10.5px; color:var(--text-muted);">' + (m.role === 'user' ? 'You' : 'AI Coach') + ':</strong> ' + esc(m.text) +
                  '</div>';
                }).join('') +
              '</div>' +
              '<form id="form-fi-bot" style="display:flex; gap:6px; margin-top:auto;">' +
                '<input id="fi-bot-input" class="input" type="text" placeholder="Ask AI Coach about rules, script, or HOLD gates..." />' +
                '<button type="submit" class="btn btn-primary btn-xs">Ask</button>' +
              '</form>' +
            '</div>' +
          '</div>' +

          '<form id="form-fi-sim" class="card" style="display:flex; flex-direction:column; gap:14px;">' +
            '<div class="card-header"><h3 class="card-title">Step 1 · Pre-Audit, Probing Call &amp; Routing Decision</h3></div>' +
            '<div style="display:flex; flex-direction:column; gap:8px;">' +
              '<div class="field-label">RingCentral Call Flow · Ask All 4 Required Probing Questions Before Scheduling</div>' +
              '<div class="grid-2">' + probeButtonsHtml + '</div>' +
            '</div>' +

            '<div class="grid-3">' +
              '<div class="form-group"><label class="form-label" for="sim-readiness">System Boxes &amp; Docs Decision</label>' +
                '<select id="sim-readiness" class="select">' +
                  '<option value="proceed">Proceed to Schedule / Route Special Protocol</option>' +
                  '<option value="hold">Place on HOLD / Escalate Issue First</option>' +
                '</select>' +
              '</div>' +
              '<div class="form-group"><label class="form-label" for="sim-protocol">Special Case / Reassignment Protocol</label>' +
                '<select id="sim-protocol" class="select">' +
                  '<option value="standard">Standard Final Inspection Scheduling</option>' +
                  '<option value="hers-hold">Incomplete HERS -> HOLD &amp; Coordinate HERS Dept</option>' +
                  '<option value="hcd-mobile">Mobile Home / HCD Direct Inspector (3 Dates · Do NOT say iPermit)</option>' +
                  '<option value="riverside-selfcert">Riverside County -> Contact Robert Magana -> Reassign Mike</option>' +
                  '<option value="lost-og">Lost OG/OTC -> Inspections Dept Duplicate + CC John Nethercut</option>' +
                  '<option value="palm-desert-virtual">Palm Desert Virtual -> Forward Photos &amp; Reassign Christian Christobal</option>' +
                  '<option value="sc-north-reassign">SC North Ladder/Tech -> Reassign to Jess &amp; Jose</option>' +
                  '<option value="ipermit-ladder-first">iPermit Ladder -> Confirm Robert Magana First (No Date Until Confirmed)</option>' +
                '</select>' +
              '</div>' +
              '<div class="form-group"><label class="form-label" for="sim-identity">Caller Identity Rule</label>' +
                '<select id="sim-identity" class="select">' +
                  '<option value="ipermit">Standard: "Thank you for calling iPermit..."</option>' +
                  '<option value="contractor-behalf">HCD / Inspector Rule: Calling on behalf of Contractor (NEVER say iPermit)</option>' +
                '</select>' +
              '</div>' +
            '</div>' +

            '<div class="grid-2">' +
              '<div class="form-group"><label class="form-label" for="sim-channel">Scheduling Channel</label>' +
                '<select id="sim-channel" class="select">' +
                  '<option value="portal">City / County Online Portal</option>' +
                  '<option value="email">City Inspection Email Request</option>' +
                  '<option value="ivr">Automated Phone System (IVR)</option>' +
                  '<option value="live-phone">Live City Representative / Voicemail</option>' +
                  '<option value="hcd-direct">HCD Inspector Direct Phone / Text</option>' +
                  '<option value="hold-reassign">Placed on HOLD / Reassigned to Specialist</option>' +
                '</select>' +
              '</div>' +
              '<div class="form-group"><label class="form-label" for="sim-template">Confirmation / Escalation Template</label>' +
                '<select id="sim-template" class="select">' +
                  '<option value="no-ladder">Homeowner Confirmation (No Ladder Required)</option>' +
                  '<option value="ho-ladder">Homeowner Confirmation (Homeowner Provides Ladder)</option>' +
                  '<option value="contractor-ladder">Homeowner Confirmation (Contractor / iPermit Provides Ladder)</option>' +
                  '<option value="hers-hold">HERS Hold Notification (Email HERS Dept)</option>' +
                  '<option value="duplicate-cc-john">Request to Duplicate Email + CC John Nethercut</option>' +
                  '<option value="palm-desert-photo">Palm Desert Virtual Photo Forward (Christian Christobal)</option>' +
                  '<option value="reassigned">Internal Reassignment Note Only (Do Not Confirm Homeowner Date Yet)</option>' +
                '</select>' +
              '</div>' +
            '</div>' +

            '<div>' +
              '<div class="field-label" style="margin-bottom:6px;">Step 2 · Arrange Bottom-Up iPermit Pro Documentation Order (Move ↑ / ↓)</div>' +
              '<div style="display:flex; flex-direction:column; gap:5px;">' + orderRowsHtml + '</div>' +
            '</div>' +

            '<div style="display:flex; gap:12px; flex-wrap:wrap;">' +
              '<label class="checkbox-pill"><input id="sim-disclaimer" type="checkbox" checked /><span>Include "Requested dates &amp; timeframes are not guaranteed" disclaimer</span></label>' +
            '</div>' +

            '<div class="modal-actions" style="justify-content:flex-end;">' +
              '<button type="submit" class="btn btn-primary">Grade &amp; Submit Simulation</button>' +
            '</div>' +
          '</form>' +

          '<div class="card">' +
            '<div class="card-header"><h3 class="card-title">Recent Simulation Scorecards (' + attempts.length + ')</h3></div>' +
            '<div class="table-wrap"><table><thead><tr><th>Trainee</th><th>Scenario</th><th>Score</th><th>Result</th><th>Completed</th></tr></thead><tbody>' +
              (attemptRows || '<tr><td colspan="5" class="empty-state">No simulations graded yet. Complete a scenario above!</td></tr>') +
            '</tbody></table></div>' +
          '</div>' +
        '</section>' +
      '</div>';
  }

  function gradeSubmission(payload) {
    var scen = SCENARIOS.find(function (s) { return s.id === simUi.selectedId; }) || SCENARIOS[0];
    var probed = simUi.askedProbes[scen.id] || {};
    var askedAllFour = Boolean(probed.docs && probed.ladder && probed.access && probed.dates);
    var bottomUpCorrect = BOTTOM_UP_EXPECTED.every(function (step, i) {
      return simUi.bottomUpOrder[i] === step;
    });

    var checks = [
      {
        label: '4 Mandatory Probing Questions Asked',
        ok: askedAllFour,
        note: askedAllFour ? 'All 4 probing checks completed during homeowner call.' : 'Ask all 4 probing questions (Docs, Ladder, Gate Code, Preferred+Backup Dates) — never assume!'
      },
      {
        label: 'System Readiness / Hold Gate',
        ok: payload.readiness === scen.expected.readiness,
        note: payload.readiness === scen.expected.readiness ? 'Correct readiness/hold decision.' : ('Expected "' + scen.expected.readiness + '" based on System Boxes & Permit status.')
      },
      {
        label: 'Special Case & Reassignment Protocol',
        ok: payload.protocol === scen.expected.protocol,
        note: payload.protocol === scen.expected.protocol ? 'Matched FI02 Section 6/7 routing protocol.' : ('Expected protocol: ' + scen.expected.protocol)
      },
      {
        label: 'Caller Identity Rule',
        ok: payload.identity === scen.expected.callIdentity,
        note: payload.identity === scen.expected.callIdentity ? 'Followed correct contractor/iPermit disclosure rule.' : ('Expected caller identity: ' + scen.expected.callIdentity)
      },
      {
        label: 'Scheduling Channel & Confirmation Template',
        ok: payload.channel === scen.expected.channel && payload.template === scen.expected.template,
        note: (payload.channel === scen.expected.channel && payload.template === scen.expected.template)
          ? 'Selected valid City/Contractor channel and template.'
          : ('Expected channel="' + scen.expected.channel + '" and template="' + scen.expected.template + '".')
      },
      {
        label: 'Mandatory No-Guarantee Disclaimer',
        ok: !scen.expected.requireDisclaimer || !!payload.disclaimer,
        note: payload.disclaimer ? 'Timeframe no-guarantee disclaimer included.' : 'FI02 SOP requires stating requested dates & timeframes are NOT guaranteed.'
      },
      {
        label: 'Bottom-Up iPermit Pro Order',
        ok: !scen.expected.requireBottomUp || bottomUpCorrect,
        note: bottomUpCorrect ? 'Documented strictly from bottom upward (Proof -> 3-item Call Log -> Status -> External Note -> Text Last -> Assign Yourself).' : 'Reorder steps strictly bottom-to-top (1. Proof -> 2. Call Log -> 3. Status -> 4. External Note -> 5. Text Last -> 6. Assign Yourself).'
      }
    ];

    var passedCount = checks.filter(function (c) { return c.ok; }).length;
    var score = Math.round((passedCount / checks.length) * 100);
    simUi.lastResult = {
      scenarioId: scen.id,
      scenarioCode: scen.code,
      scenarioTitle: scen.title,
      score: score,
      passedCount: passedCount,
      checks: checks
    };
    if (Solari.Store && typeof Solari.Store.recordSimAttempt === 'function') {
      Solari.Store.recordSimAttempt(simUi.lastResult);
    }
    return simUi.lastResult;
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.FiSimulator = {
    SCENARIOS: SCENARIOS,
    BOTTOM_UP_EXPECTED: BOTTOM_UP_EXPECTED,
    render: renderFiSimulator,
    selectScenario: function (id) {
      simUi.selectedId = id;
      simUi.lastResult = null;
    },
    markProbe: function (key) {
      var sid = simUi.selectedId;
      simUi.askedProbes[sid] = simUi.askedProbes[sid] || {};
      simUi.askedProbes[sid][key] = true;
    },
    moveBottomUpStep: function (idx, dir) {
      var target = idx + dir;
      if (target < 0 || target >= simUi.bottomUpOrder.length) return;
      var tmp = simUi.bottomUpOrder[idx];
      simUi.bottomUpOrder[idx] = simUi.bottomUpOrder[target];
      simUi.bottomUpOrder[target] = tmp;
    },
    setBottomUpOrder: function (arr) {
      if (Array.isArray(arr) && arr.length === BOTTOM_UP_EXPECTED.length) {
        simUi.bottomUpOrder = arr.slice();
      }
    },
    toggleReference: function () {
      simUi.referenceOpen = !simUi.referenceOpen;
    },
    selectScriptTab: function (tab) {
      simUi.scriptTab = tab || 'opening';
    },
    getSuggestedScript: function () {
      var scen = SCENARIOS.find(function (s) { return s.id === simUi.selectedId; }) || SCENARIOS[0];
      return getSuggestedScript(scen, simUi.scriptTab);
    },
    askAiBot: askAiBot,
    clearBotChat: function () {
      delete simUi.botMessages[simUi.selectedId];
    },
    gradeSubmission: gradeSubmission
  };
})(window);
