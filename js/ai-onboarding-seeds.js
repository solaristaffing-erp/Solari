(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var DEFAULT_CLIENT_TRACKS = [
    {
      id: 'ipermit-general',
      client: 'iPermit',
      name: 'iPermit — General Operations',
      audioUrl: 'assets/onboarding-audio/mod4_client_ipermit.mp3',
      mediaType: 'audio/mpeg',
      voice: 'Alnilam',
      script: 'Welcome to the final module. Here is what sets top-performing Solari VAs apart when supporting our US client iPermit: US Pacific Time discipline, SOP and Airtable codebook accuracy, early escalation, and clean daily EOD summaries.',
      channels: ['#general', '#announcements', '#attendance', '#ipermit-ops'],
      expectations: [
        'US Pacific Time (PT) discipline and crisp, polite, proactive US-client communication across email, calls, and notes.',
        '100% SOP & Airtable Codebook accuracy — never guess addresses, inspection dates, contractor notes, or confirmation numbers.',
        'Day 1 Tool Stack: Solari Operations Hub (Agent Workspace), Zoho CRM, iPermit Pro, Airtable Codebook, RingCentral, and Solari WireGuard US VPN.',
        'Ownership & Early Escalation: Flag portal blocks, missing docs, or frustrated callers early with complete facts instead of letting jobs stall.'
      ],
      scenarios: [
        { id: 's1', prompt: 'A frustrated US contractor calls saying their inspection was delayed and demands an immediate same-day reschedule without checking the city codebook. How do you respond and what steps do you take?' },
        { id: 's2', prompt: 'Halfway through your US Pacific Time shift, your primary home internet suddenly disconnects. Walk through the exact steps you take in the first 10 minutes.' }
      ]
    },
    {
      id: 'ipermit-permitting',
      client: 'iPermit',
      name: 'iPermit — Permitting',
      audioUrl: 'assets/onboarding-audio/mod4_client_ipermit.mp3',
      mediaType: 'audio/mpeg',
      voice: 'Alnilam',
      script: 'iPermit Permitting track: verify city licensing, CF1R/LOA/site plans, and municipal portal requirements with zero guesswork using Solari WireGuard VPN and Permit Application Hub.',
      channels: ['#general', '#announcements', '#attendance', '#ipermit-ops', '#permitting'],
      expectations: [
        'Verify CSLB, city business licenses, CF1R/LOA, and site plans before filing in municipal portals via US WireGuard VPN.',
        'Capture submission proof and update iPermit Pro / Zoho CRM immediately after filing.',
        'Escalate missing contractor documents or portal account blockers early with exact job numbers and city names.'
      ],
      scenarios: [
        { id: 's1', prompt: 'You discover a municipality requires a current city business license that is missing from the job packet. How do you document and escalate this without delaying the permit?' },
        { id: 's2', prompt: 'Your municipal portal throws an access block mid-filing while your shift is active. What security/VPN and escalation steps do you follow?' }
      ]
    },
    {
      id: 'ipermit-final-inspection',
      client: 'iPermit',
      name: 'iPermit — Final Inspections',
      audioUrl: 'assets/onboarding-audio/mod4_client_ipermit.mp3',
      mediaType: 'audio/mpeg',
      voice: 'Alnilam',
      script: 'iPermit Final Inspections track: follow the Operations Hub 3-step workflow, review every Airtable City & Contractor Guidebook alert (such as Split System tech on-site and ladder rules), and complete all 4 QA checks before closing.',
      channels: ['#general', '#announcements', '#attendance', '#ipermit-ops', '#finalinspection'],
      expectations: [
        'Follow the 3-step Final Inspection Operations Hub workflow (1. H/O Info, 2. Inspection & Tags, 3. Summary & Copy) and start SLA on Phone # entry.',
        'Always review Live Airtable Guidebook Alerts (e.g., Split System contractor on-site, ladder bookings, advance-notice windows) before saving.',
        'Complete all 4 QA checkboxes (Proof Uploaded First, 3-Item Call Log, 6-Item Ext Notes, H/O Notified Last) and maintain clean EOD logs.'
      ],
      scenarios: [
        { id: 's1', prompt: 'During Airtable search for a Split System HVAC job, a Guidebook Alert flags that a contractor technician must be requested on-site. What exact actions do you take before calling the homeowner and saving?' },
        { id: 's2', prompt: 'A homeowner hangs up before providing availability, and your internet flickers right afterward. How do you properly disposition the job and communicate with your Supervisor?' }
      ]
    },
    {
      id: 'ipermit-invoicing',
      client: 'iPermit',
      name: 'iPermit — Invoicing',
      audioUrl: 'assets/onboarding-audio/mod4_client_ipermit.mp3',
      mediaType: 'audio/mpeg',
      voice: 'Alnilam',
      script: 'iPermit Invoicing track: reconcile QuickBooks invoice numbers, permit fee lines, and Zoho billing statuses within same-day SLA and verify clean EOD reconciliation.',
      channels: ['#general', '#announcements', '#attendance', '#ipermit-ops', '#invoicing'],
      expectations: [
        'Verify every QB Invoice #, customer company name, fee breakdown, and Fees-in-Ext flag against Zoho CRM and municipal receipts.',
        'Maintain target processing speed and 5-minute AHT SLA complexity guidelines while keeping QA >= 97%.',
        'Flag fee discrepancies immediately to Hold/Flagged with clear notes before EOD clock-out.'
      ],
      scenarios: [
        { id: 's1', prompt: 'You notice a municipal permit receipt amount does not match the fee entered in the external portal by $85. How do you handle the invoice and escalate?' },
        { id: 's2', prompt: 'You are 20 minutes before end-of-shift and still have 6 complex invoices in queue. How do you handle timekeeping, OT rules, and your EOD update?' }
      ]
    },
    {
      id: 'solari-general',
      client: 'Solari Staffing',
      name: 'General Solari (No Client Track)',
      audioUrl: 'assets/onboarding-audio/mod4_client_ipermit.mp3',
      mediaType: 'audio/mpeg',
      voice: 'Alnilam',
      script: 'Welcome to Solari Staffing! Uphold our core pillars of reliability, accuracy, proactive Rocket.Chat communication, and strict RA 10173 data privacy across every assignment.',
      channels: ['#general', '#announcements', '#attendance'],
      expectations: [
        'Maintain strict US/PH shift adherence, accurate Solari ERP timekeeping, and proactive Rocket.Chat availability.',
        'Follow documented SOPs, protect confidential data under RA 10173, and escalate blockers early with clear facts.',
        'Deliver clean daily EOD updates and uphold professional client-ready communication.'
      ],
      scenarios: [
        { id: 's1', prompt: 'A US stakeholder asks you via email to share internal credentials with a third-party contractor not listed in your SOP. How do you respond?' },
        { id: 's2', prompt: 'An unexpected power interruption hits your area 90 minutes before your shift. What exact steps do you take?' }
      ]
    }
  ];

  var DEFAULT_TEMPLATE = {
    policyVersion: '2026.12-v1',
    baseMedia: {
      welcome_intro: {
        key: 'welcome_intro',
        label: 'Welcome Intro',
        url: 'assets/onboarding-audio/welcome_intro.mp3',
        mediaType: 'audio/mpeg',
        voice: 'Alnilam',
        script: 'Welcome to Solari Staffing, and congratulations on joining the team! Over the next four short modules, I will walk you through everything you need for a smooth Day 1.'
      },
      mod1_company_policy: {
        key: 'mod1_company_policy',
        label: 'Module 1 · Company Policy & Sanctions',
        url: 'assets/onboarding-audio/mod1_company_policy.mp3',
        mediaType: 'audio/mpeg',
        voice: 'Alnilam',
        script: 'At Solari Staffing, we connect dedicated remote professionals in the Philippines with US businesses that rely on us every single day. Reliability, accuracy, and trust guide every shift.'
      },
      mod2_requirements_intro: {
        key: 'mod2_requirements_intro',
        label: 'Module 2 · Requirements & Profile Intake',
        url: 'assets/onboarding-audio/mod2_requirements_intro.mp3',
        mediaType: 'audio/mpeg',
        voice: 'Alnilam',
        script: 'Now let us get your employee profile and payout details ready. Please submit your 5 required items: Valid Government ID with Address, 2x2 ID Picture, Wise Account details, Complete Residential Address, and Active Phone Number.'
      },
      mod3_erp_walkthrough: {
        key: 'mod3_erp_walkthrough',
        label: 'Module 3 · How to Use Solari ERP',
        url: 'assets/onboarding-audio/mod3_erp_walkthrough.mp3',
        mediaType: 'audio/mpeg',
        voice: 'Alnilam',
        script: 'Let us take a quick tour of Solari ERP — your daily hub for timekeeping, Operations Hub workflows, timesheets, Apply OT requests, and payroll.'
      },
      outro_complete: {
        key: 'outro_complete',
        label: 'Completion Outro',
        url: 'assets/onboarding-audio/outro_complete.mp3',
        mediaType: 'audio/mpeg',
        voice: 'Alnilam',
        script: 'Awesome work! You have completed all four Solari Staffing onboarding modules. HR is reviewing your requirements, and once verified your Solari ERP login and Rocket.Chat account will be activated automatically.'
      }
    },
    policyCards: [
      { id: 'mission', title: '1. Solari Staffing Mission & US-Client Operations', summary: 'Dedicated PH remote professionals powering daily US business operations built on Reliability, Accuracy, and Trust.' },
      { id: 'timekeeping', title: '2. Shift Adherence & Honest Timekeeping', summary: 'Align to assigned US shift (PT/EST), clock in/out and log breaks accurately in Solari ERP, give >=2 hours advance notice in Rocket.Chat + Supervisor for emergencies, and zero tolerance for time-clock fraud or mouse jigglers.' },
      { id: 'exclusivity', title: '3. Shift Exclusivity & Anti-Moonlighting', summary: 'During paid Solari shift hours, 100% of your focus belongs to your assigned role. No second jobs or side client work during Solari hours.' },
      { id: 'privacy', title: '4. Client Data Privacy, Confidentiality & Security (RA 10173)', summary: 'Strictly comply with the Philippine Data Privacy Act of 2012 (Republic Act No. 10173) and client NDAs. Never download client files to personal devices, never share logins/screenshots externally, and always use Solari WireGuard VPN where required.' },
      { id: 'comms', title: '5. Communication, Responsiveness & Workspace Standards', summary: 'Stay active on Rocket.Chat during shift, submit daily EOD reports before clocking out, maintain a quiet workspace with clear headset, and keep backup ISP + backup power ready.' },
      { id: 'nonsolicit', title: '6. Non-Solicitation', summary: 'Never solicit direct employment, side arrangements, or bypass Solari Staffing with any active or former Solari client.' }
    ],
    sanctionsGrid: [
      { level: 'Level 1 — Minor', color: 'amber', examples: 'Isolated tardiness, missed EOD log, minor SOP documentation error, brief delayed Rocket.Chat reply.', action: 'Documented Coaching & Verbal Warning with immediate corrective guidance.' },
      { level: 'Level 2 — Moderate', color: 'orange', examples: 'Repeated tardiness/absences, failure to give 2-hour notice, recurring QA/SOP misses, unprofessional tone, unapproved break overruns.', action: 'Formal Written Warning / Notice to Explain (NTE), Performance Improvement Plan (PIP), or Unpaid Suspension.' },
      { level: 'Level 3 — Severe (Zero Tolerance)', color: 'red', examples: 'Time-clock fraud / mouse jigglers, moonlighting during paid Solari hours, client data/RA 10173 breach, sharing credentials, non-solicitation breach, AWOL / abandonment.', action: 'Immediate Preventive Suspension and Termination following Due Process Notice to Explain (NTE).' }
    ],
    mod1Quiz: [
      { id: 'm1q1', question: 'If an emergency or outage prevents you from starting your shift on time, how much advance notice should you give in Rocket.Chat and to your Supervisor?', options: ['No notice needed if under 1 hour', 'At least 2 hours before shift (or immediately if mid-shift)', 'Wait until the end of the week'], correctIndex: 1 },
      { id: 'm1q2', question: 'Which of the following is classified as a Level 3 (Zero-Tolerance) offense?', options: ['Asking a clarifying SOP question in Rocket.Chat', 'Time-clock fraud, moonlighting during paid shift hours, or saving client data to personal devices', 'Requesting pre-approved PTO two weeks ahead'], correctIndex: 1 },
      { id: 'm1q3', question: 'Under the Philippine Data Privacy Act (RA 10173) and Solari security policy, how should client files and credentials be handled?', options: ['Keep strictly inside approved portals/VPN — never share logins or save client files to personal devices', 'Back up client spreadsheets to personal Google Drive for convenience', 'Share logins with teammates when going on break'], correctIndex: 0 }
    ],
    mod3Cards: [
      { title: 'Clock-In, Breaks & Clock-Out', body: 'Log in via Clerk at erp.solaristaffing.net. Always clock in on shift start, record Paid (10m Break / 5m Bio) and Unpaid (1h Lunch) breaks accurately, and confirm Clock Out when finishing.' },
      { title: 'Billability & 40-Hour Lock', body: 'Agent roles are automatically classified as Billable (other roles Non-Billable). Regular billable hours are capped at 40 hours/week; only Supervisor-approved OT can exceed the 40-hour lock.' },
      { title: 'Overtime (Apply OT & Cancel)', body: 'Excess hours beyond 8 hours/day or 40 hours/week must be submitted using the Apply OT modal. You can withdraw a pending request anytime with Cancel OT Request.' },
      { title: 'Payroll Proration & Payslips', body: 'First cutoff payout is prorated by Training/Start Date. Est. Cut-off Payout counts approved regular + approved OT hours only. Absences/lates show under Deductions & Adjustments, and finalized payslips email automatically.' }
    ],
    mod3Quiz: [
      { id: 'm3q1', question: 'What is the regular weekly billable cap for Agents in Solari ERP?', options: ['30 hours/week', '40 hours/week (with approved OT exempted)', '60 hours/week'], correctIndex: 1 },
      { id: 'm3q2', question: 'When are excess hours eligible for an Apply OT request?', options: ['Beyond 8 hours/day or 40 hours/week', 'Any time you take a shorter lunch', 'Automatically paid without approval'], correctIndex: 0 },
      { id: 'm3q3', question: 'Which hours are included in your Est. Cut-off Payout and Payroll calculation?', options: ['All pending and unapproved punches', 'Approved regular hours and approved OT hours only', 'Scheduled hours even if absent'], correctIndex: 1 },
      { id: 'm3q4', question: 'How do you receive your official Solari Payslip once payroll receives Final Approval?', options: ['It is automatically emailed to your registered email with a downloadable PDF', 'You must manually create it in Excel', 'It is posted publicly in #general'], correctIndex: 0 }
    ],
    clientTracks: DEFAULT_CLIENT_TRACKS
  };

  var GEMINI_VOICES = [
    { id: 'Alnilam', label: 'Alnilam — Firm Authoritative Male (Default)' },
    { id: 'Orus', label: 'Orus — Crisp Corporate Male' },
    { id: 'Charon', label: 'Charon — Warm Informative Male' },
    { id: 'Sulafat', label: 'Sulafat — Warm Professional Female' },
    { id: 'Kore', label: 'Kore — Clear Corporate Female' }
  ];

  function inferClientTrackForCandidate(cand, req) {
    var hay = [
      cand && cand.client,
      cand && cand.workflow,
      cand && cand.roleApplied,
      req && req.client,
      req && req.workflow,
      req && req.title
    ].join(' ').toLowerCase();
    if (hay.indexOf('final inspection') !== -1 || hay.indexOf('fi02') !== -1) return 'ipermit-final-inspection';
    if (hay.indexOf('invoic') !== -1 || hay.indexOf('billing') !== -1) return 'ipermit-invoicing';
    if (hay.indexOf('permit') !== -1 && hay.indexOf('ipermit') !== -1) return 'ipermit-permitting';
    if (hay.indexOf('ipermit') !== -1) return 'ipermit-general';
    return 'solari-general';
  }

  function getDefaultChannelsForTrack(trackId) {
    var found = DEFAULT_CLIENT_TRACKS.find(function (t) { return t.id === trackId; });
    return found ? found.channels.slice() : ['#general', '#announcements', '#attendance'];
  }

  Solari.OnboardingSeeds = {
    DEFAULT_TEMPLATE: DEFAULT_TEMPLATE,
    DEFAULT_CLIENT_TRACKS: DEFAULT_CLIENT_TRACKS,
    GEMINI_VOICES: GEMINI_VOICES,
    inferClientTrackForCandidate: inferClientTrackForCandidate,
    getDefaultChannelsForTrack: getDefaultChannelsForTrack
  };
})(window);
