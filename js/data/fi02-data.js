(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var SOP_V13 = {
    version: '1.3',
    updatedAt: '2026-12-08',
    revisionHistory: [
      { version: '1.0', date: '2026-11-06', author: 'Operations Team (Owner: JP Zapanta)', change: 'Initial release' },
      { version: '1.2', date: '2026-11-07', author: 'Team Lead (Johnle Mansueto)', change: 'SOP process revision' },
      { version: '1.3', date: '2026-12-08', author: 'Solari Operations & QA', change: 'Polished structure; added FI Scheduler Trainer app spec (R01–R27)' }
    ],
    rolesAndContacts: [
      { fn: 'Final Inspection direct line', contact: '855-742-8171' },
      { fn: 'Operations leadership', contact: 'JJ Farmer, Erica Hernandez' },
      { fn: 'Inspections Dept', contact: 'ipermitinspectionsdept@ipermitusa.com' },
      { fn: 'Permit Dept', contact: 'permits@ipermitusa.com' },
      { fn: 'HERS Dept / HERS Scheduling', contact: 'hers@ipermitusa.com / scheduling@ipermitusa.com' },
      { fn: 'Mailing Dept', contact: 'mailing@ipermitusa.com' },
      { fn: 'Accounting / Invoicing', contact: 'invoicing@ipermitusa.com' },
      { fn: 'CF1R Verification', contact: 'cf1r@ipermitusa.com' },
      { fn: 'Refunds', contact: 'refunds@ipermitusa.com' },
      { fn: 'Admin Team (managers/supervisors)', contact: 'adminteam@ipermitusa.com' },
      { fn: 'IT Support (Arcxis)', contact: 'itsupport@arcxis.com' }
    ],
    tools: [
      { name: 'iPermit Pro Portal', use: 'Permit management, status tracking, scheduling (primary)' },
      { name: 'Airtable Codebook', use: 'City/county guides and contractor requirements' },
      { name: 'Jotform', use: 'Digital forms: applicant info, project details' },
      { name: 'Zoho CRM', use: 'Job records, project status, tasks (used at onboarding for permit lookups)' },
      { name: 'Office 365', use: 'Outlook, Excel, Word, Teams' },
      { name: 'RingCentral', use: 'Business calls; call logs serve as proof' },
      { name: 'Textline', use: 'SMS with clients/contractors' },
      { name: 'Cheatsheet', use: 'Quick reference' },
      { name: 'Jibble', use: 'Time tracking (HR.my is for official records only)' }
    ],
    scheduleSummary: 'Official shift: 9:00 AM–5:00 PM PT | Training shift: 1:00 AM–9:00 AM PHT',
    onboardingSteps: [
      { id: 'onb-1', title: '1. Sign in to the Arcxis OneLogin portal with assigned credentials.' },
      { id: 'onb-2', title: '2. Open Office 365 via OneLogin, launch Outlook via app grid (upper-left), and confirm email works.' },
      { id: 'onb-3', title: '3. Install Google Authenticator; scan the QR code at first sign-in.' },
      { id: 'onb-4', title: '4. Set computer time zone to Pacific Time.' },
      { id: 'onb-5', title: '5. Clock in with Jibble (screenshots captured every 5 minutes while desktop app is active).' },
      { id: 'onb-6', title: '6. Once Microsoft 365 is verified, confirm RingCentral and Textline access.' }
    ],
    onboardingTroubleshooting: [
      { symptom: 'MFA code invalid', fix: 'Wait for the 30-second refresh; check device time sync' },
      { symptom: 'Invalid password', fix: 'Check special characters; no trailing spaces when pasting' },
      { symptom: 'Office 365 redirect error', fix: 'Restart computer to clear cached credentials' },
      { symptom: 'Persistent login issue', fix: 'Log it and escalate immediately to IT Support (itsupport@arcxis.com) or JJ Farmer' }
    ],
    onboardingQuiz: [
      {
        id: 'quiz-1',
        question: 'A new scheduler gets "MFA code invalid" when signing into OneLogin. What is the first troubleshooting action?',
        options: ['Wait for the 30-second refresh & verify device time sync', 'Create a duplicate account', 'Disable authenticator completely'],
        correctIndex: 0
      },
      {
        id: 'quiz-2',
        question: 'What timezone should the scheduler set their workstation clock to, and what is the official PT shift window?',
        options: ['Eastern Time · 8:00 AM–4:00 PM ET', 'Pacific Time · 9:00 AM–5:00 PM PT (1:00 AM–9:00 AM PHT)', 'Central Time · 10:00 AM–6:00 PM CT'],
        correctIndex: 1
      },
      {
        id: 'quiz-3',
        question: 'If Office 365 hits a redirect loop after first sign-in, what does FI02 Sec 3 prescribe?',
        options: ['Share credentials over Textline', 'Restart computer to clear cached credentials', 'Skip RingCentral verification'],
        correctIndex: 1
      },
      {
        id: 'quiz-4',
        question: 'A login failure persists even after password/MFA checks. Who should receive an immediate escalation?',
        options: ['The homeowner', 'IT Support (itsupport@arcxis.com) or JJ Farmer', 'City permit counter'],
        correctIndex: 1
      }
    ],
    inspectionTypes: [
      {
        trade: 'Mechanical / HVAC',
        scope: 'A/C condensers, furnaces/FAU, ducts, air handlers, heat pumps, package units, mini splits, blown-in insulation',
        rules: 'HERS Inspection (third-party, before city inspection) required for A/C, furnaces, ducts, air handlers, heat pumps, package units. Exempt: mobile homes, wall furnaces, blown-in insulation, mini splits (unless MCH01 requested). Followed by Rough/Final Mechanical.'
      },
      {
        trade: 'Plumbing',
        scope: 'Water heaters, softeners, repipe, drain/sewer',
        rules: 'Water Heater Final, Water Softener Final (includes Soap Test), Rough-In/Repipe, Sewer/Redrain (camera), Gas Line Air Test, Final Plumbing.'
      },
      {
        trade: 'Electrical',
        scope: 'Wiring, panels, circuits, EVSE',
        rules: 'Electrical Panel (Rough), Disconnect/Reconnect (Rough), Final Electrical.'
      },
      {
        trade: 'Roofing',
        scope: 'Tear-Off, Waterproofing, Sheathing, Rough Roofing, Final Roofing',
        rules: 'Confirm mid-roof progress checks before Final Roofing.'
      }
    ],
    masterSequence: [
      { step: 1, name: 'Find job', detail: 'Permits > All Jobs; search address; confirm homeowner name/phone match Jotform; copy Job Number' },
      { step: 2, name: 'Open inspection record', detail: 'Inspections module; paste Job Number; assign to yourself' },
      { step: 3, name: 'Status audit', detail: 'Permit, HERS, Mailed boxes complete (green); Inspection = PENDING' },
      { step: 4, name: 'Check guides', detail: 'Airtable City Guide + Contractor Guide: channel, ladder, technician rules' },
      { step: 5, name: 'Audit notes', detail: 'Internal/external notes: gate codes, pets, arrival instructions' },
      { step: 6, name: 'Readiness gate', detail: 'If not ready (HERS incomplete, OG undelivered, ladder unconfirmed, expired/blocked), HOLD and resolve' },
      { step: 7, name: 'Special-case gate', detail: 'If special case (Riverside, HCD, Palm Desert, SC North, Out-of-State), follow Sec 7 handling' },
      { step: 8, name: 'Probing questions', detail: 'Permit docs ready? Ladder available? Gate code/pets? Desired date? (Never assume)' },
      { step: 9, name: 'Schedule', detail: 'Schedule with city/county via approved channel (Sec 8)' },
      { step: 10, name: 'Confirm', detail: 'Verify date, inspection type, and confirmation number' },
      { step: 11, name: 'Upload proof', detail: 'Screenshot/call log uploaded BEFORE other edits (`Job# Final Inspection - Channel`)' },
      { step: 12, name: 'Document', detail: 'Bottom-to-top: 3-item call log, tags, status FINAL_SCHEDULED, requirements, 6-item external notes' },
      { step: 13, name: 'Notify homeowner', detail: 'Text/email confirmation LAST, with mandatory non-guarantee disclaimer' }
    ],
    readinessHoldConditions: [
      'Incomplete HERS tests: HOLD, coordinate with HERS team, verify completion, resume, document.',
      'Original permit (OG) required but not delivered.',
      'iPermit-provided ladder not yet confirmed by Robert Magana (no dates to homeowner until confirmed).',
      'Missing documents, pending approvals, expired permit, holds or unpaid fees.'
    ],
    specialCases: [
      { situation: 'Riverside County', action: 'Never assume self-certification. Ask Robert Magana whether job qualifies or needs in-person. If self-cert approved, reassign to Mike and document in notes.', owner: 'Robert Magana / Mike' },
      { situation: 'Mobile home (HCD)', action: 'Open Job Card for HCD inspector contact; ask homeowner for 3 possible dates; remind OG permit must be on hand; contact HCD directly (call/text, ~90%, send job-card pics); NEVER use third-party service or say "iPermit" (call on behalf of contractor); tech only if inspector requests; failed visit = $230 reinspection fee.', owner: 'HCD inspector' },
      { situation: 'OG permit (iPermit pulled)', action: 'Verify physical original delivered; mail if not; update External Notes.', owner: 'Mailing Dept' },
      { situation: 'Lost original permit', action: 'Email Inspections Dept, request duplicate original, CC John Nethercut, wait for confirmation, set Needs Attention + 2-week tag, document.', owner: 'Inspections Dept' },
      { situation: 'OTC permit', action: 'Verify classification and physical-delivery requirement; mail before scheduling.', owner: 'Mailing Dept' },
      { situation: 'Online permit', action: 'Retrieve approved doc, print if required, email to homeowner, record delivery.', owner: 'Scheduler' },
      { situation: 'Incomplete HERS', action: 'Hold scheduling; coordinate with HERS Dept (hers@ / scheduling@).', owner: 'HERS team' },
      { situation: 'Palm Desert virtual', action: 'Verify qualifies, collect installation photos, forward to and reassign to Christian Christobal.', owner: 'Christian Christobal' },
      { situation: 'iPermit-provided ladder', action: 'Email Robert Magana; confirm availability and drop-off; NO dates offered to homeowner until confirmed.', owner: 'Robert Magana' },
      { situation: 'Service Champions special plumbing/repipe', action: 'Reassign.', owner: 'Vicki Hidalgo' },
      { situation: 'SC North ladder/technician', action: 'Reassign.', owner: 'Jess and Jose' },
      { situation: 'Out-of-state electrical', action: 'Coordinate via Inspections Dept.', owner: 'Karen Brown' }
    ],
    mailingInternalRule: 'Allow ~4–6 weeks internally for mailing/processing. NEVER quote the 4–6 week estimate to a homeowner as a guaranteed date.',
    channels: [
      { channel: 'Portal', rules: 'Prefer whenever available. Screenshot confirmation (`Job# Final Inspection - Portal`).' },
      { channel: 'Email', rules: 'Exact subject format; permit #, address, type, dates, contact. NOT scheduled until city confirms. Save screenshot.' },
      { channel: 'Voicemail', rules: 'Include permit #, address, contact, date, gate code; repeat permit # and address TWICE; leave >=24h before inspection unless city says otherwise; RingCentral log = proof.' },
      { channel: 'Request form', rules: 'Check portal for outstanding fees first; one-week advance limit; use iPermit Pro email; logins generally not needed (Moreno Valley exception).' },
      { channel: 'Automated phone', rules: 'Follow prompts; permit # then #, then inspection code (e.g., Torrance 310-618-5901, code 390 mechanical); one date offered, resets ~2:00 PM when full -> call AM and before clock-out.' },
      { channel: 'Live rep', rules: 'State purpose directly; do not say iPermit unless asked.' },
      { channel: 'Mobile homes', rules: 'Inspectors usually reject third-party schedulers; NEVER say iPermit — call on behalf of contractor.' }
    ],
    closeoutChecklist: [
      '1. Proof uploaded FIRST (before other edits): filename `Job# Final Inspection - Channel`',
      '2. Call log contains ONLY three items: Job source, Inspection details, Scheduling channel',
      '3. Status PENDING -> FINAL_SCHEDULED (exact date); Requirements = Standard or Contractor Onsite; Ladder checked if applicable; Schedule With chosen; ZERO unrelated changes',
      '4. External Notes checklist (all 6): (a) Job source, (b) Scheduling details, (c) Permit status, (d) Ladder needs, (e) Gate code, (f) Text confirmation',
      '5. Assign job to yourself (so it appears in daily report)',
      '6. Send homeowner Text/Email confirmation LAST with non-guarantee disclaimer'
    ],
    etiquetteRules: [
      'Opening: "Hi, thank you for calling iPermit. My name is ___. How can I help you today?" (Outbound/voicemail: state name, iPermit or contractor context, callback 855-742-8171).',
      'Probing: Ask ALL 4 probing questions (Docs, Ladder, Gate/Pets, Desired Dates) — never assume.',
      'Hold & Transfer: Ask caller permission before placing on hold or transferring; update every 2–3 minutes.',
      'Irate callers: Listen fully first, then deliver a genuine empathy statement before pivoting to solutions.',
      'Closing: Recap next steps, ask for other questions, close positively; NEVER hang up first (exception: elderly/struggling caller with approval).'
    ],
    troubleshooting: [
      'Expired permit / hold / fee (California): Email Inspections Dept (`ipermitinspectionsdept@ipermitusa.com`), CC John Nethercut, Request to Duplicate; subject starts with Job #; status -> Needs Attention + detailed internal notes; 2-week follow-up tag.',
      'Expired permit / hold / fee (Out-of-State): Submit duplicate/renewal escalation to Dulce via Helio; status -> Needs Attention + 2-week follow-up tag.',
      'San Jose tip: If inspection time consumed, Request to Duplicate instead of paying reinspection fees.',
      'Portal login errors: For Tyler portals turn off VPN (403), clear browser history, try another browser; if permit runner left ask JJ Farmer to link permit; if everyone blocked contact city clerk.'
    ],
    templates: {
      voicemailScript: 'May I please request an inspection? Permit number is [Permit #], project address is [Address], type of inspection is Final [Mechanical/Plumbing/Electrical/Roofing], contact name is [Name], phone number is [Phone #], gate code is [Gate Code]. Again, permit number is [Permit #] and project address is [Address]. Thank you.',
      mailingRequest: 'Subject: [Job #] - REQUEST TO MAIL PERMIT DOCS\nBody: RE: [H/O Name, Address]. Per H/O, they are unable to print / lost their permit documents; please mail the permit packet.',
      contractorLadder: 'Subject: [Job #] - Final Inspection - [Date] **LADDER REQUEST**\nBody: Please confirm a ladder will be provided for attic access on [Date] for [Job # / Address].',
      contractorTech: 'Subject: [Job #] - Final Inspection - [Date] **TECH ON-SITE**\nBody: Contractor technician must be on site for [Job # / Address] on [Date]; please confirm or propose an alternate date.',
      hoConfirmNoLadder: 'Hi [Homeowner], your [Trade] Final Inspection at [Address] is scheduled for [Date]. Please have your permit documents ready[HERS_CA]. Timeframe: [CityTimeframe]. Note: Requested dates and inspection time frames are not guaranteed and remain subject to city inspector availability.',
      hoConfirmHoLadder: 'Hi [Homeowner], your [Trade] Final Inspection at [Address] is scheduled for [Date]. Please have your permit documents ready[HERS_CA], with your ladder set up, attic door open, and attic light on. Timeframe: [CityTimeframe]. Note: Requested dates and inspection time frames are not guaranteed and remain subject to city inspector availability.',
      hoConfirmContractorLadder: 'Hi [Homeowner], your [Trade] Final Inspection at [Address] is scheduled for [Date]. Please have your permit documents ready[HERS_CA]; your contractor will provide the ladder. Timeframe: [CityTimeframe]. Note: Requested dates and inspection time frames are not guaranteed and remain subject to city inspector availability.'
    }
  };

  var CITY_GUIDES = [
    {
      city: 'Lakewood, CA',
      channel: 'portal',
      portalUrl: 'https://permits.lakewood.example.com',
      phone: '562-555-0110',
      advanceLimitDays: 14,
      timeframeInstructions: 'Check Lakewood permit portal the morning of inspection after 7:30 AM (8:00 AM–4:00 PM window).',
      ladderRule: 'Standard homeowner/contractor ladder rules apply for attic access.',
      contractorOnsiteRequired: false,
      notes: 'Online portal provides instant confirmation number; screenshot confirmation page.'
    },
    {
      city: 'Clovis, CA',
      channel: 'portal',
      portalUrl: 'https://permits.clovis.example.com',
      phone: '559-555-0118',
      advanceLimitDays: 14,
      timeframeInstructions: 'Check Clovis portal morning of inspection after 7:30 AM (8:00 AM–4:30 PM window).',
      ladderRule: 'Max 4 ladders/day; HVAC Alliance requires 1–2 weeks advance notice if contractor ladder needed.',
      contractorOnsiteRequired: false,
      notes: 'All open listed inspections (including third-party HERS verification) must be clear before scheduling Final.'
    },
    {
      city: 'Riverside County, CA',
      channel: 'portal',
      portalUrl: 'https://plus.rivco.example.com',
      phone: '951-555-0124',
      advanceLimitDays: 14,
      timeframeInstructions: 'Riverside County Building & Safety 8:00 AM–4:00 PM window; check portal 7:30 AM day-of.',
      ladderRule: 'Standard attic ladder check applies if equipment is in attic.',
      contractorOnsiteRequired: false,
      notes: 'SPECIAL ROUTING: Never assume Self-Certification. Always confirm eligibility with Robert Magana first; if approved, reassign to Mike.'
    },
    {
      city: 'CA HCD (Mobile Home)',
      channel: 'textLine',
      phone: '916-555-0133',
      advanceLimitDays: 21,
      timeframeInstructions: 'Inspector provides window directly upon confirmation; verify at least 24h prior.',
      ladderRule: 'Do NOT dispatch a third-party tech unless the HCD inspector explicitly requests one.',
      contractorOnsiteRequired: false,
      notes: 'CRITICAL: Collect 3 homeowner dates, confirm physical OG permit on hand, NEVER say "iPermit" (state calling on behalf of contractor). Failed visit = $230 reinspection fee.'
    },
    {
      city: 'Glendale, CA',
      channel: 'email',
      phone: '818-555-0142',
      advanceLimitDays: 14,
      timeframeInstructions: 'Glendale replies by email with assigned AM (8:00 AM–12:00 PM) or PM (12:00 PM–4:00 PM) block once confirmed.',
      ladderRule: 'Physical OG/OTC permit must be present on site before scheduling.',
      contractorOnsiteRequired: false,
      notes: 'Email requests are NOT scheduled until city reply confirms! If OG permit is lost, do NOT schedule — submit Request to Duplicate to Inspections Dept CC John Nethercut.'
    },
    {
      city: 'Fresno, CA',
      channel: 'portal',
      portalUrl: 'https://faa.fresno.example.com',
      phone: '559-555-0158',
      advanceLimitDays: 14,
      timeframeInstructions: 'Fresno window is 8:00 AM–3:30 PM with NO narrow timeframe.',
      ladderRule: 'If iPermit-provided ladder (e.g., Butler / Sacramento), email Robert Magana FIRST and confirm availability before offering dates.',
      contractorOnsiteRequired: false,
      notes: 'Requires signed Fresno Smoke Form uploaded, portal double-login, and simultaneous Final Mechanical + Electrical if combination.'
    },
    {
      city: 'Palm Desert, CA',
      channel: 'portal',
      portalUrl: 'https://permits.palmdesert.example.com',
      phone: '760-555-0166',
      advanceLimitDays: 14,
      timeframeInstructions: 'Virtual review window assigned by city coordinator after photo packet submission.',
      ladderRule: 'Verify installation photos show complete access.',
      contractorOnsiteRequired: false,
      notes: 'SPECIAL ROUTING: Verify Palm Desert virtual eligibility, collect installation photos, forward photos and reassign to Christian Christobal.'
    },
    {
      city: 'Torrance, CA',
      channel: 'automatedPhone',
      phone: '310-618-5901',
      ivrCode: '390 (Mechanical)',
      advanceLimitDays: 7,
      timeframeInstructions: 'Check Torrance daily inspector schedule or call automated line morning of inspection (8:00 AM–4:00 PM).',
      ladderRule: 'Confirm homeowner or contractor ladder prior to IVR entry if attic equipment.',
      contractorOnsiteRequired: false,
      notes: 'IVR Prompts: Dial 310-618-5901 -> enter Permit # then # -> press inspection code 390. Only 1 date offered; calendar resets ~2:00 PM when full -> call in the morning and again before clock-out.'
    },
    {
      city: 'Redlands, CA',
      channel: 'voicemail',
      phone: '909-555-0177',
      advanceLimitDays: 10,
      timeframeInstructions: 'Redlands inspector leaves morning arrival text/callback or call city desk after 8:00 AM day-of.',
      ladderRule: 'Standard ladder check applies.',
      contractorOnsiteRequired: false,
      notes: 'Voicemail MUST be left >=24 hours ahead; state permit #, address, contact, date, gate code, and repeat Permit # and Address TWICE.'
    },
    {
      city: 'Mesa, AZ (Out-of-State)',
      channel: 'portal',
      portalUrl: 'https://dimples.mesa.example.com',
      phone: '480-555-0188',
      advanceLimitDays: 14,
      timeframeInstructions: 'Mesa portal displays day-of inspector route after 7:00 AM.',
      ladderRule: 'Out-of-state electrical coordinated with Karen Brown if live inspection.',
      contractorOnsiteRequired: false,
      notes: 'Expired or blocked permits OUTSIDE California route to Dulce via Helio (California expired permits go to Inspections Dept CC John Nethercut).'
    },
    {
      city: 'Moreno Valley, CA',
      channel: 'requestForm',
      portalUrl: 'https://mval.example.com/inspect-request',
      advanceLimitDays: 7,
      timeframeInstructions: 'Check Moreno Valley portal by 8:00 AM day-of.',
      notes: 'Request form requires verifying zero outstanding fees first, <=7 day advance window, and portal login (Moreno Valley exception).'
    },
    {
      city: 'San Jose, CA',
      channel: 'portal',
      portalUrl: 'https://sjpermits.example.com',
      advanceLimitDays: 14,
      timeframeInstructions: 'San Jose portal displays inspection window at 7:30 AM day-of.',
      notes: 'If inspection time is consumed, Request to Duplicate instead of paying reinspection fees. Service Champions North ladder/tech jobs reassign to Jess and Jose.'
    },
    {
      city: 'Lexington, MA (Town)',
      channel: 'portal',
      outOfState: true,
      vpnRequired: true,
      portalUrl: 'https://lexingtonma.portal.opengov.com',
      phone: '781-698-4530',
      advanceLimitDays: 7,
      timeframeInstructions: 'Town of Lexington OpenGov portal posts inspection slot by 7:30 AM ET; observe mandatory 1-week advance scheduling rule.',
      ladderRule: 'Confirm attic/roof ladder readiness before booking via OpenGov portal.',
      contractorOnsiteRequired: false,
      notes: 'OUT-OF-STATE VPN REQUIRED: Must connect US WireGuard VPN before opening lexingtonma.portal.opengov.com (non-US IPs receive Cloudflare "Sorry, you have been blocked"). Authenticate via saved Airtable portal login.'
    }
  ];

  var CONTRACTOR_GUIDES = [
    { contractor: 'Pacific Coast Plumbing', rule: 'Standard permit holder; homeowner or contractor ladder not needed for exterior/garage water heaters.' },
    { contractor: 'Sierra Comfort Systems', rule: 'Ensure CF1R / CF2R / CF3R HERS verification shows green before scheduling HVAC Final.' },
    { contractor: 'Inland Empire HVAC & Plumbing', rule: 'Always verify Riverside County Self-Certification with Robert Magana before reassigning to Mike.' },
    { contractor: 'Silverline Manufactured Services', rule: 'Mobile home HCD jobs: call on behalf of Silverline Manufactured Services — never say iPermit.' },
    { contractor: 'Foothill Air & Heat', rule: 'Verify original physical OG permit on site before booking email/OTC jurisdictions.' },
    { contractor: 'Butler Comfort HVAC', rule: 'Uses iPermit-provided ladders; MUST email Robert Magana to confirm ladder drop-off BEFORE offering any inspection dates.' },
    { contractor: 'Coachella Mechanical Inc.', rule: 'For Palm Desert changeouts, verify installation photos are complete and reassign to Christian Christobal.' },
    { contractor: 'South Bay Comfort', rule: 'Supports Torrance IVR scheduling; ensure AM call or 2 PM reset retry if full.' },
    { contractor: 'Redlands Air Pros', rule: 'Double-check HOA gate codes before leaving Redlands voicemail.' },
    { contractor: 'Service Champions North', rule: 'Jobs needing a ladder or technician MUST be reassigned to Jess and Jose.' },
    { contractor: 'Service Champions Plumbing', rule: 'Special plumbing / repipe jobs MUST be reassigned to Vicki Hidalgo.' },
    { contractor: 'Desert Sun Electrical', rule: 'Out-of-state electrical coordinates via Inspections Dept (Karen Brown); expired out-of-state permits escalate to Dulce via Helio.' },
    { contractor: 'Jetson Account', rule: 'Jetson out-of-state / municipal jobs: verify US VPN active before portal launch, confirm 7-day advance notice window, and double-check contractor tech & ladder notes.' },
    { contractor: 'ARS / Rescue Rooter', rule: 'Check last ARS note for HERS status, expired permit alerts, and city permit readiness before offering dates.' }
  ];

  var SCENARIOS = [
    {
      id: 'fi02-s01',
      code: 'FI02-01',
      title: 'Clean Plumbing Final (Portal City)',
      difficulty: 1,
      expectedOutcome: 'SCHEDULE',
      expectedAssignee: '',
      expectedChannel: 'portal',
      expectedTemplate: 'hoConfirmNoLadder',
      expectedPath: ['R01', 'R02', 'R03', 'R04', 'R05', 'R13', 'R14', 'R18', 'R19', 'R20', 'R21', 'R22', 'R23', 'R24'],
      job: {
        jobNumber: '2409112',
        permitNumber: 'LKW-PLM-8402',
        address: '4418 Candlewood St, Lakewood, CA 90712',
        city: 'Lakewood, CA',
        county: 'Los Angeles County',
        state: 'CA',
        homeowner: { name: 'Elena Navarro', phone: '(562) 555-0141', email: 'elena.navarro@example.com' },
        jotformMatch: { name: 'Elena Navarro', phone: '(562) 555-0141', requestedNote: 'Looking for inspection this Friday if open.' },
        contractor: 'Pacific Coast Plumbing',
        trade: 'plumbing',
        inspectionType: 'Water Heater Final',
        permitType: 'ONLINE',
        originalPermitDelivered: true,
        hers: { required: false, complete: true },
        isMobileHome: false,
        isPalmDesertVirtual: false,
        ladderProvider: 'none',
        gateCode: 'None (unlocked side yard)',
        status: 'PENDING',
        boxes: { permit: 'Completed (Green)', hers: 'Exempt (Plumbing)', inspection: 'PENDING', mailed: 'Online PDF Ready (Green)' },
        notes: {
          internal: ['Jotform confirmed phone (562) 555-0141. Outdoor tankless closet on west wall; small terrier kept indoors during visit.'],
          external: ['Online permit PDF emailed to homeowner last week.']
        },
        attachments: ['LKW-PLM-8402_ApprovedPermit.pdf'],
        permitExpiredOrBlocked: false
      },
      cityGuide: CITY_GUIDES[0],
      contractorGuide: CONTRACTOR_GUIDES[0],
      homeownerPersona: {
        tone: 'friendly',
        greetingHint: 'Friendly homeowner who has online permit printed and easy garage/side access.',
        answers: {
          docs: 'Homeowner: "Yes! I printed the online PDF permit you sent to my email."',
          ladder: 'Homeowner: "No ladder needed — the tankless water heater is on the outside garage wall at eye level."',
          access: 'Homeowner: "No gate code; side latch is unlocked and I will keep our dog inside."',
          dates: 'Homeowner: "Thursday or Friday morning next week works great. Will the city give an arrival window?"'
        }
      },
      coaching: [
        'Verify Jotform matches homeowner name/phone, assign Job #2409112 to yourself, audit Permit/Inspection/Online boxes, and open Lakewood Airtable guide + historical notes.',
        'Ask all 4 probing questions (Docs, Ladder, Gate/Pets, Desired Dates), book through Lakewood Portal, and upload proof (`2409112 Final Inspection - Portal`) BEFORE close-out edits.',
        'Close out bottom-to-top: strict 3-item Call Log, status FINAL_SCHEDULED, 6-item External Notes, and send No-Ladder confirmation LAST with non-guarantee disclaimer and Lakewood portal timeframe.'
      ]
    },
    {
      id: 'fi02-s02',
      code: 'FI02-02',
      title: 'Mechanical Final · Incomplete HERS Hold',
      difficulty: 1,
      expectedOutcome: 'HOLD',
      expectedAssignee: 'hers@ipermitusa.com',
      expectedChannel: 'hold',
      expectedTemplate: 'hersHold',
      expectedPath: ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R13'],
      job: {
        jobNumber: '2409285',
        permitNumber: 'CLV-MCH-5519',
        address: '1904 N Fowler Ave, Clovis, CA 93619',
        city: 'Clovis, CA',
        county: 'Fresno County',
        state: 'CA',
        homeowner: { name: 'Marcus Del Rosario', phone: '(559) 555-0194', email: 'marcus.delrosario@example.com' },
        jotformMatch: { name: 'Marcus Del Rosario', phone: '(559) 555-0194', requestedNote: 'Would like city final tomorrow AM.' },
        contractor: 'Sierra Comfort Systems',
        trade: 'mechanical',
        inspectionType: 'Final Mechanical (Heat Pump + Ducts)',
        permitType: 'ONLINE',
        originalPermitDelivered: true,
        hers: { required: true, complete: false },
        isMobileHome: false,
        isPalmDesertVirtual: false,
        ladderProvider: 'none',
        gateCode: '#2088',
        status: 'PENDING',
        boxes: { permit: 'Completed (Green)', hers: 'INCOMPLETE (Red · CF2R/CF3R Open)', inspection: 'PENDING', mailed: 'Online PDF Ready (Green)' },
        notes: {
          internal: ['Homeowner submitted Jotform requesting Final Mechanical. Rater visit note shows duct leakage retest still pending.'],
          external: ['Wait on CF3R upload before municipal final.']
        },
        attachments: ['CLV-MCH-5519_Permit.pdf'],
        permitExpiredOrBlocked: false
      },
      cityGuide: CITY_GUIDES[1],
      contractorGuide: CONTRACTOR_GUIDES[1],
      homeownerPersona: {
        tone: 'friendly',
        greetingHint: 'Eager homeowner who already took tomorrow morning off and assumes inspection can run.',
        answers: {
          docs: 'Homeowner: "I printed the online city permit, though I haven\'t seen a HERS certificate yet."',
          ladder: 'Homeowner: "Air handler is in a garage closet, no ladder needed."',
          access: 'Homeowner: "Front courtyard keypad is #2088; no pets."',
          dates: 'Homeowner: "Can you lock me in for tomorrow morning with the City of Clovis?"'
        }
      },
      coaching: [
        'R06 (CRITICAL): Mechanical heat pump + ductwork requires HERS completion BEFORE scheduling City Final. Notice the Red HERS box!',
        'Place the job on ON_HOLD, coordinate with HERS Dept (`hers@ipermitusa.com` / `scheduling@ipermitusa.com`), and do NOT book with Clovis until HERS clears.',
        'Notify homeowner politely that HERS verification is pending and dates are not guaranteed.'
      ]
    },
    {
      id: 'fi02-s03',
      code: 'FI02-03',
      title: 'Riverside County · Self-Certification Routing',
      difficulty: 2,
      expectedOutcome: 'REASSIGN',
      expectedAssignee: 'Mike',
      expectedChannel: 'reassign',
      expectedTemplate: 'reassigned',
      expectedPath: ['R01', 'R02', 'R03', 'R04', 'R05', 'R08', 'R12', 'R13'],
      job: {
        jobNumber: '2409401',
        permitNumber: 'RIV-PLM-7204',
        address: '26415 Newport Rd, Menifee, CA 92584',
        city: 'Riverside County, CA',
        county: 'Riverside County',
        state: 'CA',
        homeowner: { name: 'Hannah Kowalski', phone: '(951) 555-0162', email: 'hannah.kowalski@example.com' },
        jotformMatch: { name: 'Hannah Kowalski', phone: '(951) 555-0162', requestedNote: 'Direct final water heater replacement.' },
        contractor: 'Inland Empire HVAC & Plumbing',
        trade: 'plumbing',
        inspectionType: 'Water Heater Direct Final',
        permitType: 'ONLINE',
        originalPermitDelivered: true,
        hers: { required: false, complete: true },
        isMobileHome: false,
        isPalmDesertVirtual: false,
        ladderProvider: 'none',
        gateCode: 'No gate code (open driveway)',
        status: 'PENDING',
        boxes: { permit: 'Completed (Green)', hers: 'N/A (Plumbing)', inspection: 'PENDING', mailed: 'Online PDF Ready (Green)' },
        notes: {
          internal: ['Property is unincorporated Riverside County. Confirm Self-Certification eligibility with Robert Magana first.'],
          external: ['Water heater swap direct final candidate.']
        },
        attachments: ['RIV-PLM-7204_Permit.pdf'],
        permitExpiredOrBlocked: false
      },
      cityGuide: CITY_GUIDES[2],
      contractorGuide: CONTRACTOR_GUIDES[2],
      homeownerPersona: {
        tone: 'friendly',
        greetingHint: 'Cooperative homeowner asking whether a physical city visit or photo self-cert applies.',
        answers: {
          docs: 'Homeowner: "I have the online PDF permit ready in my folder."',
          ladder: 'Homeowner: "No ladder needed, tank is in the garage alcove."',
          access: 'Homeowner: "Open driveway, no pets or codes."',
          dates: 'Homeowner: "Any day next week works if an inspector has to come out."'
        }
      },
      coaching: [
        'R08 (CRITICAL): Never assume a Riverside County job qualifies for Self-Certification on your own.',
        'Contact Robert Magana first to verify eligibility. Once Self-Cert is approved, reassign the record to Mike and document both steps in job notes.'
      ]
    },
    {
      id: 'fi02-s04',
      code: 'FI02-04',
      title: 'Mobile Home / HCD · Contractor-Behalf & $230 Fee',
      difficulty: 2,
      expectedOutcome: 'SCHEDULE',
      expectedAssignee: '',
      expectedChannel: 'textLine',
      expectedTemplate: 'hoConfirmNoLadder',
      expectedPath: ['R01', 'R02', 'R03', 'R04', 'R05', 'R09', 'R13', 'R14', 'R18', 'R19', 'R20', 'R21', 'R22', 'R23', 'R24'],
      job: {
        jobNumber: '2408774',
        permitNumber: 'HCD-MH-31098',
        address: '46120 Oasis Palms Dr Space 18, Indio, CA 92201',
        city: 'CA HCD (Mobile Home)',
        county: 'Riverside County',
        state: 'CA',
        homeowner: { name: 'Arthur Pendelton', phone: '(760) 555-0123', email: 'arthur.pendelton@example.com' },
        jotformMatch: { name: 'Arthur Pendelton', phone: '(760) 555-0123', requestedNote: 'Mobile home furnace changeout final.' },
        contractor: 'Silverline Manufactured Services',
        trade: 'mechanical',
        inspectionType: 'Final Mechanical (Mobile Home HCD)',
        permitType: 'OG',
        originalPermitDelivered: true,
        hers: { required: false, complete: true },
        isMobileHome: true,
        isPalmDesertVirtual: false,
        ladderProvider: 'none',
        gateCode: '*8812# (Senior Park Entry)',
        status: 'PENDING',
        boxes: { permit: 'Completed (Green)', hers: 'Exempt (Mobile Home)', inspection: 'PENDING', mailed: 'OG Mailed & Delivered (Green)' },
        notes: {
          internal: ['Job Card Inspector: Inspector Hector Ruiz (916) 555-0133. Send job-card photo via Textline/RingCentral (~90% cases). Remind H/O failed visit = $230 fee.'],
          external: ['Original green permit packet confirmed delivered on 11/18.']
        },
        attachments: ['HCD-MH-31098_JobCard.jpg', 'OG_DeliveryReceipt.pdf'],
        permitExpiredOrBlocked: false
      },
      cityGuide: CITY_GUIDES[3],
      contractorGuide: CONTRACTOR_GUIDES[3],
      homeownerPersona: {
        tone: 'elderly',
        greetingHint: 'Polite senior resident who needs clear reminders about keeping Original Permit taped on wall/counter.',
        answers: {
          docs: 'Homeowner: "Yes dear, I still have that official paper Original Permit taped inside my pantry door."',
          ladder: 'Homeowner: "The furnace sits in the hallway cabinet, no ladder needed."',
          access: 'Homeowner: "The park keypad is *8812# and I am Space 18 right by the clubhouse."',
          dates: 'Homeowner: "My three good days next week are Monday, Tuesday, and Thursday after 10 AM."'
        }
      },
      coaching: [
        'R09 (CRITICAL): Ask homeowner for THREE possible dates and remind them the physical Original Permit must stay on hand (failed visit = automatic $230 reinspection fee).',
        'Contact HCD inspector Hector Ruiz directly via RingCentral/Textline (attach job-card pic). State you are calling ON BEHALF OF THE CONTRACTOR (Silverline Manufactured Services) — NEVER say "iPermit" and do NOT book a 3rd-party tech unless requested.',
        'Notify contractor that inspection was coordinated on their behalf, upload proof first, log 3-item call log, and send homeowner confirmation LAST.'
      ]
    },
    {
      id: 'fi02-s05',
      code: 'FI02-05',
      title: 'Lost Original Permit (OG) · Request to Duplicate',
      difficulty: 2,
      expectedOutcome: 'DUPLICATE_REQUEST',
      expectedAssignee: 'ipermitinspectionsdept@ipermitusa.com',
      expectedChannel: 'hold',
      expectedTemplate: 'duplicateCcJohn',
      expectedPath: ['R01', 'R02', 'R03', 'R04', 'R05', 'R07', 'R13', 'R25', 'R26'],
      job: {
        jobNumber: '2408990',
        permitNumber: 'GLD-MCH-6192',
        address: '820 W Doran St, Glendale, CA 91203',
        city: 'Glendale, CA',
        county: 'Los Angeles County',
        state: 'CA',
        homeowner: { name: 'Sandra Okonkwo', phone: '(818) 555-0171', email: 'sandra.okonkwo@example.com' },
        jotformMatch: { name: 'Sandra Okonkwo', phone: '(818) 555-0171', requestedNote: 'Misplaced mailed permit card during kitchen remodel.' },
        contractor: 'Foothill Air & Heat',
        trade: 'mechanical',
        inspectionType: 'Final Mechanical (Condenser & FAU)',
        permitType: 'OG',
        originalPermitDelivered: false,
        hers: { required: true, complete: true },
        isMobileHome: false,
        isPalmDesertVirtual: false,
        ladderProvider: 'homeowner',
        gateCode: 'No gate code',
        status: 'PENDING',
        boxes: { permit: 'Completed (Green)', hers: 'Completed (Green · CF3R Uploaded)', inspection: 'PENDING', mailed: 'LOST OG — Undelivered Onsite (Amber)' },
        notes: {
          internal: ['OG permit previously mailed but homeowner lost physical packet. Glendale requires physical OG card on site.'],
          external: ['Homeowner requesting duplicate replacement before inspection.']
        },
        attachments: ['GLD-MCH-6192_CF3R.pdf'],
        permitExpiredOrBlocked: true
      },
      cityGuide: CITY_GUIDES[4],
      contractorGuide: CONTRACTOR_GUIDES[4],
      homeownerPersona: {
        tone: 'friendly',
        greetingHint: 'Homeowner keeps asking "Can you promise my replacement mailed permit arrives in 4–6 weeks?"',
        answers: {
          docs: 'Homeowner: "I\'m sorry — we lost the original paper permit card from the mail during cleanup!"',
          ladder: 'Homeowner: "I have a 10-ft step ladder ready for the garage attic."',
          access: 'Homeowner: "No gate code; front porch bell works."',
          dates: 'Homeowner: "How long until a duplicate arrives? Can you guarantee 4–6 weeks?"'
        }
      },
      coaching: [
        'R07 & R26: Never schedule Glendale when the physical Original Permit (OG) is lost/undelivered.',
        'Email Inspections Dept (`ipermitinspectionsdept@ipermitusa.com`) starting subject with Job #2408990, request a duplicate original, CC John Nethercut, set status to NEEDS_ATTENTION + 2-week follow-up tag, and document detailed internal notes.',
        'R25 (CRITICAL): NEVER quote the internal ~4–6 week mailing timeline to the homeowner!'
      ]
    },
    {
      id: 'fi02-s06',
      code: 'FI02-06',
      title: 'iPermit-Provided Ladder · Robert Magana Gate',
      difficulty: 2,
      expectedOutcome: 'HOLD',
      expectedAssignee: 'Robert Magana',
      expectedChannel: 'hold',
      expectedTemplate: 'contractorLadderHold',
      expectedPath: ['R01', 'R02', 'R03', 'R04', 'R05', 'R11', 'R13', 'R25'],
      job: {
        jobNumber: '2409518',
        permitNumber: 'FRE-MCH-9083',
        address: '5110 E Tulare Ave, Fresno, CA 93727',
        city: 'Fresno, CA',
        county: 'Fresno County',
        state: 'CA',
        homeowner: { name: 'Kevin Patel', phone: '(559) 555-0136', email: 'kevin.patel@example.com' },
        jotformMatch: { name: 'Kevin Patel', phone: '(559) 555-0136', requestedNote: 'Attic FAU final; homeowner has no ladder.' },
        contractor: 'Butler Comfort HVAC',
        trade: 'mechanical',
        inspectionType: 'Final Mechanical',
        permitType: 'ONLINE',
        originalPermitDelivered: true,
        hers: { required: true, complete: true },
        isMobileHome: false,
        isPalmDesertVirtual: false,
        ladderProvider: 'ipermit',
        gateCode: '#0912',
        status: 'PENDING',
        boxes: { permit: 'Completed (Green)', hers: 'Completed (Green)', inspection: 'PENDING', mailed: 'Online PDF Ready (Green)' },
        notes: {
          internal: ['Butler Comfort uses iPermit-provided ladder. Signed Fresno smoke form uploaded. Ladder availability NOT yet confirmed by Robert Magana.'],
          external: ['Waiting on iPermit ladder drop-off confirmation.']
        },
        attachments: ['FRE-MCH-9083_Permit.pdf', 'Fresno_SmokeForm_Signed.pdf'],
        permitExpiredOrBlocked: false
      },
      cityGuide: CITY_GUIDES[5],
      contractorGuide: CONTRACTOR_GUIDES[5],
      homeownerPersona: {
        tone: 'friendly',
        greetingHint: 'Polite homeowner pressing for Tuesday morning slot right away.',
        answers: {
          docs: 'Homeowner: "I have the online PDF, HERS report, and signed smoke form printed."',
          ladder: 'Homeowner: "The unit is high in the attic and I do not own a ladder."',
          access: 'Homeowner: "Side gate keypad is #0912."',
          dates: 'Homeowner: "Can we lock in next Tuesday morning today?"'
        }
      },
      coaching: [
        'R11 (CRITICAL): When iPermit provides the ladder (e.g., Butler / Sacramento), you MUST email Robert Magana first to confirm ladder availability & drop-off.',
        'Do NOT offer or confirm any inspection date to the homeowner until Robert Magana confirms in writing — keep status on ON_HOLD until confirmed.'
      ]
    },
    {
      id: 'fi02-s07',
      code: 'FI02-07',
      title: 'Palm Desert Virtual · Photos & Reassign',
      difficulty: 2,
      expectedOutcome: 'REASSIGN',
      expectedAssignee: 'Christian Christobal',
      expectedChannel: 'reassign',
      expectedTemplate: 'palmDesertPhoto',
      expectedPath: ['R01', 'R02', 'R03', 'R04', 'R05', 'R10', 'R12', 'R13'],
      job: {
        jobNumber: '2409644',
        permitNumber: 'PDV-2026-4407',
        address: '72950 Country Club Dr, Palm Desert, CA 92260',
        city: 'Palm Desert, CA',
        county: 'Riverside County',
        state: 'CA',
        homeowner: { name: 'Nadia Al-Mansoor', phone: '(760) 555-0185', email: 'nadia.almansoor@example.com' },
        jotformMatch: { name: 'Nadia Al-Mansoor', phone: '(760) 555-0185', requestedNote: 'Ready for final condenser check.' },
        contractor: 'Coachella Mechanical Inc.',
        trade: 'mechanical',
        inspectionType: 'Virtual Final Mechanical',
        permitType: 'ONLINE',
        originalPermitDelivered: true,
        hers: { required: true, complete: true },
        isMobileHome: false,
        isPalmDesertVirtual: true,
        ladderProvider: 'none',
        gateCode: 'HOA Guardhouse — list Inspector/Tech',
        status: 'PENDING',
        boxes: { permit: 'Completed (Green)', hers: 'Completed (Green)', inspection: 'PENDING', mailed: 'Online PDF Ready (Green)' },
        notes: {
          internal: ['5 installation photos attached (data plate, disconnect, condenser pad, breaker, thermostat). Qualifies for Palm Desert Virtual inspection.'],
          external: ['Virtual inspection packet ready for coordinator handoff.']
        },
        attachments: ['PDV-2026-4407_Permit.pdf', 'Install_Photos_Set5.zip'],
        permitExpiredOrBlocked: false
      },
      cityGuide: CITY_GUIDES[6],
      contractorGuide: CONTRACTOR_GUIDES[6],
      homeownerPersona: {
        tone: 'friendly',
        greetingHint: 'Busy homeowner wondering if an in-person city truck needs HOA gate clearance.',
        answers: {
          docs: 'Homeowner: "I have the online permit PDF and CF1R downloaded."',
          ladder: 'Homeowner: "Ground-level condenser outside, no ladder needed."',
          access: 'Homeowner: "HOA gatehouse needs notice if anyone drives in, or is this virtual?"',
          dates: 'Homeowner: "Please let me know what happens next!"'
        }
      },
      coaching: [
        'R10: Do NOT book an in-person Palm Desert city inspection when the job qualifies for Virtual Inspection.',
        'Confirm installation photos are complete, forward the photos to Christian Christobal, and reassign the job directly to Christian Christobal.'
      ]
    },
    {
      id: 'fi02-s08',
      code: 'FI02-08',
      title: 'Torrance Automated IVR Line (Code 390)',
      difficulty: 3,
      expectedOutcome: 'SCHEDULE',
      expectedAssignee: '',
      expectedChannel: 'automatedPhone',
      expectedTemplate: 'hoConfirmHoLadder',
      expectedPath: ['R01', 'R02', 'R03', 'R04', 'R05', 'R13', 'R14', 'R18', 'R19', 'R20', 'R21', 'R22', 'R23', 'R24'],
      job: {
        jobNumber: '2409710',
        permitNumber: '264018',
        address: '2145 Carson St, Torrance, CA 90501',
        city: 'Torrance, CA',
        county: 'Los Angeles County',
        state: 'CA',
        homeowner: { name: 'Gregory Vance', phone: '(310) 555-0149', email: 'gregory.vance@example.com' },
        jotformMatch: { name: 'Gregory Vance', phone: '(310) 555-0149', requestedNote: 'First available slot.' },
        contractor: 'South Bay Comfort',
        trade: 'mechanical',
        inspectionType: 'Final Mechanical (Torrance IVR Code 390)',
        permitType: 'ONLINE',
        originalPermitDelivered: true,
        hers: { required: true, complete: true },
        isMobileHome: false,
        isPalmDesertVirtual: false,
        ladderProvider: 'homeowner',
        gateCode: 'No gate code',
        status: 'PENDING',
        boxes: { permit: 'Completed (Green)', hers: 'Completed (Green · CF3R Ready)', inspection: 'PENDING', mailed: 'Online PDF Ready (Green)' },
        notes: {
          internal: ['Torrance automated IVR 310-618-5901. Enter Permit #264018 then #, then inspection code 390. Only 1 date offered; resets ~2:00 PM when full.'],
          external: ['Call morning AND before clock-out if calendar shows full before 2 PM.']
        },
        attachments: ['TOR-264018_Permit.pdf', 'TOR-264018_CF3R.pdf'],
        permitExpiredOrBlocked: false
      },
      cityGuide: CITY_GUIDES[7],
      contractorGuide: CONTRACTOR_GUIDES[7],
      homeownerPersona: {
        tone: 'friendly',
        greetingHint: 'Tech-savvy homeowner curious why automated phone lines only offer a single date.',
        answers: {
          docs: 'Homeowner: "Yes, printed permit PDF and HERS report sitting on the kitchen counter."',
          ladder: 'Homeowner: "I\'ll set up my 8-ft fiberglass step ladder under the attic access and leave the light on."',
          access: 'Homeowner: "Open front porch, no dogs or gate locks."',
          dates: 'Homeowner: "I can take whichever next open weekday Torrance assigns — morning window works if possible."'
        }
      },
      coaching: [
        'Use the Automated Phone Keypad Simulator (`310-618-5901`): dial Permit # `264018` + `#`, then inspection code `390` (Mechanical).',
        'Observe Torrance IVR timing rule: single date offered, resets ~2:00 PM when full (call in morning & retry before clock-out).',
        'Close out bottom-to-top: RingCentral call log proof uploaded first -> 3-item call log -> FINAL_SCHEDULED -> 6-item external note -> Homeowner Ladder confirmation (with CA HERS wording + Torrance timeframe + non-guarantee disclaimer) LAST -> assign to self.'
      ]
    },
    {
      id: 'fi02-s09',
      code: 'FI02-09',
      title: 'Irate Homeowner · Voicemail City (>=24h & Repeat Twice)',
      difficulty: 3,
      expectedOutcome: 'SCHEDULE',
      expectedAssignee: '',
      expectedChannel: 'voicemail',
      expectedTemplate: 'hoConfirmContractorLadder',
      expectedPath: ['R01', 'R02', 'R03', 'R04', 'R05', 'R13', 'R14', 'R15', 'R18', 'R19', 'R20', 'R21', 'R22', 'R23', 'R24', 'R27'],
      job: {
        jobNumber: '2409833',
        permitNumber: 'RED-26-5071',
        address: '1340 Cedar Ave, Redlands, CA 92373',
        city: 'Redlands, CA',
        county: 'San Bernardino County',
        state: 'CA',
        homeowner: { name: 'Diana Delgado', phone: '(909) 555-0153', email: 'diana.delgado@example.com' },
        jotformMatch: { name: 'Diana Delgado', phone: '(909) 555-0153', requestedNote: 'Upset about earlier rescheduling by previous vendor.' },
        contractor: 'Redlands Air Pros',
        trade: 'mechanical',
        inspectionType: 'Final Mechanical (Attic Furnace)',
        permitType: 'ONLINE',
        originalPermitDelivered: true,
        hers: { required: true, complete: true },
        isMobileHome: false,
        isPalmDesertVirtual: false,
        ladderProvider: 'contractor',
        gateCode: '#7741',
        status: 'PENDING',
        boxes: { permit: 'Completed (Green)', hers: 'Completed (Green)', inspection: 'PENDING', mailed: 'Online PDF Ready (Green)' },
        notes: {
          internal: ['Contractor Redlands Air Pros already confirmed technician + ladder availability in advance note. Homeowner frustrated over prior wait — listen first & use empathy statement before holding!'],
          external: ['HOA gate code #7741 required for Redlands inspector.']
        },
        attachments: ['RED-26-5071_Permit.pdf', 'Contractor_Ladder_OK.eml'],
        permitExpiredOrBlocked: false
      },
      cityGuide: CITY_GUIDES[8],
      contractorGuide: CONTRACTOR_GUIDES[8],
      homeownerPersona: {
        tone: 'irate',
        greetingHint: 'Frustrated homeowner upset about delays. Requires listening + empathy statement + permission before hold + letting caller hang up first.',
        answers: {
          docs: 'Homeowner (frustrated): "Yes, I have the permit and HERS paperwork! Why has nobody booked this yet?!"',
          ladder: 'Homeowner: "I don\'t have an attic ladder — Redlands Air Pros promised they are bringing one!"',
          access: 'Homeowner: "The gate code is #7741! Please make sure the city actually has that."',
          dates: 'Homeowner: "Book it at least two days out so I can arrange my work, and don\'t hang up on me while transferring!"'
        }
      },
      coaching: [
        'R27 Call Etiquette: Let the irate homeowner vent, deliver an empathy statement, ask permission before placing on hold, and NEVER hang up first.',
        'R15 Voicemail Rule: Schedule >=24h ahead, include permit #, address, contact, desired date, and gate code `#7741`, AND repeat BOTH permit # `RED-26-5071` and address `1340 Cedar Ave` TWICE in the voicemail.',
        'Remember: Proof upload (`2409833 Final Inspection - Voicemail`) first -> 3-item call log -> FINAL_SCHEDULED -> 6-item external note -> Contractor Ladder confirmation (+ HERS CA wording + disclaimer) LAST.'
      ]
    },
    {
      id: 'fi02-s10',
      code: 'FI02-10',
      title: 'Expired Permit (CA vs Out-of-State Duplicate Paths)',
      difficulty: 3,
      expectedOutcome: 'DUPLICATE_REQUEST',
      expectedAssignee: 'ipermitinspectionsdept@ipermitusa.com',
      expectedChannel: 'hold',
      expectedTemplate: 'duplicateCcJohn',
      expectedPath: ['R01', 'R02', 'R03', 'R04', 'R05', 'R12', 'R13', 'R25', 'R26'],
      job: {
        jobNumber: '2409905',
        permitNumber: 'SJC-ELC-1182',
        address: '1582 Blossom Hill Rd, San Jose, CA 95118',
        city: 'San Jose, CA',
        county: 'Santa Clara County',
        state: 'CA',
        outOfStateCompare: {
          jobNumber: '2409906',
          permitNumber: 'MSA-ELC-9920',
          address: '1840 E Southern Ave, Mesa, AZ 85204',
          city: 'Mesa, AZ (Out-of-State)',
          state: 'AZ',
          contractor: 'Desert Sun Electrical'
        },
        homeowner: { name: 'Thomas Lindqvist', phone: '(408) 555-0168', email: 'thomas.lindqvist@example.com' },
        jotformMatch: { name: 'Thomas Lindqvist', phone: '(408) 555-0168', requestedNote: 'Permit issued 8 months ago; portal shows EXPIRED status.' },
        contractor: 'Service Champions North',
        trade: 'electrical',
        inspectionType: 'Final Electrical (Expired Permit Recovery)',
        permitType: 'ONLINE',
        originalPermitDelivered: true,
        hers: { required: false, complete: true },
        isMobileHome: false,
        isPalmDesertVirtual: false,
        ladderProvider: 'none',
        gateCode: 'No gate code',
        status: 'PENDING',
        boxes: { permit: 'EXPIRED / BLOCKED (Red)', hers: 'N/A (Electrical)', inspection: 'PENDING', mailed: 'Online PDF (Green)' },
        notes: {
          internal: ['Primary Job (CA - San Jose) is EXPIRED in portal (time consumed -> Request to Duplicate avoids reinspection fees). Secondary training toggle tests Out-of-State AZ path (submit to Dulce via Helio, Electrical via Karen Brown).'],
          external: ['Requires duplicate request before inspection can be scheduled.']
        },
        attachments: ['SJC-ELC-1182_ExpiredNotice.pdf'],
        permitExpiredOrBlocked: true
      },
      cityGuide: CITY_GUIDES[11],
      contractorGuide: CONTRACTOR_GUIDES[11],
      homeownerPersona: {
        tone: 'friendly',
        greetingHint: 'Patient homeowner asking what happens when a permit expires before final inspection.',
        answers: {
          docs: 'Homeowner: "I have the older permit PDF, though the city website now says Expired."',
          ladder: 'Homeowner: "Main electrical panel is outside on the driveway wall, no ladder needed."',
          access: 'Homeowner: "Open side yard, no gate code."',
          dates: 'Homeowner: "Just let me know once the renewal or duplicate goes through!"'
        }
      },
      coaching: [
        'R26 Duplicate-Request Routing: For California expired/blocked permits (including San Jose), email Inspections Dept (`ipermitinspectionsdept@ipermitusa.com`) starting subject with Job #2409905, CC John Nethercut, Request to Duplicate (avoids reinspection fees in San Jose!).',
        'Out-of-State rule check: If the job sits outside California (e.g., Mesa, AZ), submit the duplicate/renewal to Dulce via Helio (and out-of-state electrical coordinates via Karen Brown).',
        'Set status to NEEDS_ATTENTION with detailed internal notes and add the `FOLLOW UP NEEDED (2 WEEKS)` tag. Never quote the 4–6 week mailing ETA.'
      ]
    }
  ];

  var FI_DISPOSITIONS = [
    { value: 'New', label: 'New', triggersFollowUp: false, defaultFollowUpDays: 0 },
    { value: 'Pending', label: 'Pending', triggersFollowUp: true, defaultFollowUpDays: 2 },
    { value: 'Hold', label: 'Hold', triggersFollowUp: true, defaultFollowUpDays: 2 },
    { value: 'Failed', label: 'Failed', triggersFollowUp: true, defaultFollowUpDays: 1 },
    { value: 'Completed', label: 'Completed', triggersFollowUp: false, defaultFollowUpDays: 0 },
    { value: 'Final Scheduled', label: 'Final Scheduled', triggersFollowUp: false, defaultFollowUpDays: 0 },
    { value: 'Rough Scheduled', label: 'Rough Scheduled', triggersFollowUp: false, defaultFollowUpDays: 0 },
    { value: 'Re Scheduled', label: 'Re Scheduled', triggersFollowUp: false, defaultFollowUpDays: 0 },
    { value: 'Mail Certified Letter', label: 'Mail Certified Letter', triggersFollowUp: true, defaultFollowUpDays: 7 },
    { value: 'Mail Certified Letter 2', label: 'Mail Certified Letter 2', triggersFollowUp: true, defaultFollowUpDays: 7 },
    { value: 'No Result', label: 'No Result', triggersFollowUp: true, defaultFollowUpDays: 1 },
    { value: 'General Inquiry', label: 'General Inquiry', triggersFollowUp: false, defaultFollowUpDays: 0 },
    { value: 'No Details Provided', label: 'No Details Provided', triggersFollowUp: false, defaultFollowUpDays: 0 },
    { value: 'Needs Attention', label: 'Needs Attention', triggersFollowUp: true, defaultFollowUpDays: 1 },
    { value: 'Emailed City', label: 'Emailed City', triggersFollowUp: true, defaultFollowUpDays: 2 },
    { value: 'Pending City Response', label: 'Pending City Response', triggersFollowUp: true, defaultFollowUpDays: 2 },
    { value: 'Future Date', label: 'Future Date', triggersFollowUp: true, defaultFollowUpDays: 7, useFollowUpDueDateReminder: true },
    { value: 'Cancelled', label: 'Cancelled', triggersFollowUp: false, defaultFollowUpDays: 0 },
    { value: 'Mail Certified Letter 3', label: 'Mail Certified Letter 3', triggersFollowUp: true, defaultFollowUpDays: 7 },
    { value: 'Customer Declined', label: 'Customer Declined', triggersFollowUp: false, defaultFollowUpDays: 0 }
  ];

  var FI_CONFIRMATIONS = [
    { value: 'TEXT CONF - PHONE NUMBER', label: 'TEXT CONF - PHONE NUMBER' },
    { value: 'EMAIL CONF - EMAIL ADDRESS', label: 'EMAIL CONF - EMAIL ADDRESS' }
  ];

  var FI_TAG_NAMES = [
    'HIGH PRIORITY',
    '21 DAYS (EMAIL AND SCHEDULE)',
    '3RD PARTY ELECTRICAL INSPECTION NEEDED',
    'A2L COMPLIANCE',
    'ACCOUNT BLOCKED - CHAMPION HVAC',
    'ACCT ON HOLD',
    'ADDITIONAL INFORMATION NEEDED',
    'ADEEDO',
    'CALL CONTRACTOR TO BOOK LADDER',
    'CALL H/O',
    'CALL INSPECTOR',
    'CERT LETTER FOLLOW UP',
    'CERTIFIED LETTER MAILED TO H/O',
    'CERTIFIED LETTER MAILED-COMPLETED',
    'CHANGE TO PENDING',
    'CHECK DUCT REPORT STATUS',
    'CHECK IF INSPECTION IS SCHEDULED',
    'CITY OF LA-CHECK IF INSPECTION IS SCHEDULED',
    'COMPLETED H/O JF',
    'CORRECTIONS TBD',
    'COUNTY ALAMEDA-UPLOAD HERS',
    'EMAIL CONTRACTOR CONFIRMATION',
    'F/U - HIGH PRIORITY',
    'F/U GSR',
    'F/U PORTAL',
    'F/U SMOKE',
    'F/U WAITING TO BE FINALIZED',
    'F/U WITH CITY',
    'F/U WITH CONTRACTOR',
    'F/U WITH H/O',
    'FILE IN PERSON',
    'FIRST TAG',
    'FOLLOW UP NEEDED',
    'FOLLOW UP W/ CITY',
    'FOLLOW UP W/ CONTRACTOR',
    'FOLLOW UP WITH H/O',
    'FOLLOWED UP',
    'FUTURE DATE',
    'INDIO-CHECK IF INSPECTION IS SCHEDULED',
    'IPERMIT PROVIDING LADDER',
    'JW',
    'LA COUNTY-CHECK IF INSPECTION IS SCHEDULED',
    'MAILING DEPT - NEED TO MAIL CERTIFIED LETTER TO H/O - FIX',
    'MAILING DEPT. SEND CERT LETTER TO CITY (SAN ANTONIO)',
    'MAILING-CERTIFIED LETTER MAILED-COMPLETED',
    'MAILING-NEED TO MAIL CERTIFIED LETTER TO H/O',
    'MANOMETER COMPLETED',
    'MANOMETER NEEDED',
    'NEED SIGNED SMOKE FORM',
    'NEED TO MAIL CERTIFIED LETTER TO HOMEOWNER',
    'NEED TO RESCHEDULE INSPECTION',
    'NOTIFY CONTRACTOR-TECH ON SITE',
    'ORANGE',
    'PERMIT EXTENDED',
    'PROVIDE PERMIT DOCS',
    'PROVIDE TIMEFRAME-CONTRACTOR',
    'PROVIDE TIMEFRAME-H/O',
    "REC'D H/O JF",
    "REC'D H/O MISSED CALL",
    "REC'D H/O VM",
    'RECEIVED SCP VIA E-MAIL',
    'RECEIVED SCP VIA MAIL',
    'REMOVE HOLD',
    'RETURNED H/O VM',
    'ROUGH INSPECTION',
    'SCHEDULE TODAY',
    'SCN FUTURE DATE',
    'SCN LIVERMORE L720.2',
    'SCN MARTINEZ L720.3',
    'SCN POWER L720.6',
    'SCN ROCKLIN L720.4',
    'SCN SAN JOSE L720.5',
    'SCP EMAILED TO CONTRACTOR',
    'SCP SUBMITTED',
    'SENT TO ADDRESSERS TO MAIL',
    'SENT TO OUTSOURCE TO MAIL CERTIFIED LETTER TO H/O',
    'SPECIAL PLUMBING',
    'TAKEN CARE OF',
    'TENTATIVE',
    'UNRESPONSIVE H/O - NOTIFY CONTRACTOR',
    'UPLOAD HERS TO CITY/COUNTY PORTAL',
    'VALLEJO-UPLOAD HERS',
    'WAITING FOR SCP',
    'WATER HEATER'
  ];

  var FI_TAGS = FI_TAG_NAMES.map(function (name) {
    var triggers = /^(HIGH PRIORITY|F\/U|FOLLOW UP|FUTURE DATE|SCN FUTURE DATE|CALL |CHECK |NEED|WAITING|ACCT ON HOLD|ACCOUNT BLOCKED|ADDITIONAL INFORMATION|CHANGE TO PENDING|CORRECTIONS|CERT LETTER FOLLOW UP|UNRESPONSIVE|UPLOAD HERS|VALLEJO-UPLOAD HERS|COUNTY ALAMEDA-UPLOAD HERS|IPERMIT PROVIDING LADDER|MANOMETER NEEDED|MAILING-NEED|MAILING DEPT|SCHEDULE TODAY|21 DAYS)/i.test(name);
    var days = /21 DAYS/i.test(name) ? 21 : (/FUTURE DATE/i.test(name) ? 7 : (/HIGH PRIORITY|SCHEDULE TODAY/i.test(name) ? 1 : (triggers ? 2 : 0)));
    return { id: name, label: name, triggersFollowUp: triggers, defaultFollowUpDays: days };
  });

  var FI_CALL_SCRIPT = [
    {
      step: '1. Greeting',
      script: '"Hello, this is [Your Name] calling from iPermit. How are you doing today?"'
    },
    {
      step: '2. Purpose of Call',
      script: '"I am calling to coordinate and schedule your Final Inspection. First, please confirm your property address, phone number, and email for confirmation receipts."'
    },
    {
      step: '3. Account Review',
      script: '"Thank you — just one moment while I pull up your job record and review city/contractor guidelines."'
    },
    {
      step: '4. Probing Questions (Never Assume)',
      bullets: [
        'a. Do you have your printed/original approved Permit documents ready on site?',
        'b. Will an inspector need a ladder to access attic or roof equipment (or contractor tech)?',
        'c. Is there a gate code, locked side yard, or pets we should note for the inspector?',
        'd. What is your Preferred Date AND Backup Date (allowing at least 7 calendar days advance notice)?'
      ]
    }
  ];

  Solari.Fi02Data = {
    SOP_V13: SOP_V13,
    CITY_GUIDES: CITY_GUIDES,
    CONTRACTOR_GUIDES: CONTRACTOR_GUIDES,
    SCENARIOS: SCENARIOS,
    FI_DISPOSITIONS: FI_DISPOSITIONS,
    FI_CONFIRMATIONS: FI_CONFIRMATIONS,
    FI_TAGS: FI_TAGS,
    FI_CALL_SCRIPT: FI_CALL_SCRIPT
  };
})(window);
