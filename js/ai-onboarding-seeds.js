(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var DEFAULT_CLIENT_TRACKS = [
    {
      id: 'ipermit-final-inspection',
      client: 'iPermit',
      name: 'iPermit — Final Inspections',
      audioUrl: 'assets/onboarding-audio/mod4_client_ipermit_fi.mp3',
      fallbackAudioUrl: 'assets/onboarding-audio/mod4_client_ipermit.mp3',
      mediaType: 'audio/mpeg',
      voice: 'Alnilam',
      script: 'Welcome to your iPermit Final Inspections track. You will work inside the Operations Hub 3-step workflow, verify every Airtable City and Contractor Guidebook alert (such as Split System tech on-site and ladder rules), and complete all 4 QA checks before closing each job.',
      channels: ['#general', '#announcements', '#attendance', '#ipermit-ops', '#finalinspection'],
      kpis: [
        'QA Accuracy >= 97% (zero missed guidebook rules)',
        '24–48h Voicemail / Callback SLA compliance',
        'Phone-to-Close AHT & daily target tracking (Jobs/Hr)',
        'Clean EOD summary submitted before clock-out'
      ],
      expectations: [
        'Follow the 3-step Final Inspection Operations Hub workflow (1. H/O Info, 2. Inspection & Tags, 3. Summary & Copy) and start the Live SLA timer as soon as a Phone # is entered.',
        'Always review Live Airtable Guidebook Alerts (Split System contractor on-site, ladder bookings, advance-notice windows, account holds) before saving.',
        'Complete all 4 mandatory QA checkboxes (Proof Uploaded First, 3-Item Call Log, 6-Item Ext Notes, H/O Notified Last) on every scheduled job.',
        'Use accurate dispositions (Scheduled, Follow-Up, Future Dated, Unresolved, No Details Provided) and escalate city portal blockers within 15–30 minutes.'
      ],
      tools: [
        { icon: '🎯', name: 'Operations Hub (Final Inspection)', purpose: '3-step scheduling workflow, Live SLA & Guidebook Scanner' },
        { icon: '📋', name: 'Airtable Codebook', purpose: 'City & Contractor Guides, notes & inspection exceptions' },
        { icon: '🏠', name: 'iPermit Pro Portal', purpose: 'Job intake, status tracking & proof uploads' },
        { icon: '📞', name: 'RingCentral', purpose: 'US homeowner, contractor & city inspection calls' },
        { icon: '💼', name: 'Zoho CRM', purpose: 'Account updates, external notes & job records' },
        { icon: '🛡', name: 'Solari WireGuard US VPN', purpose: 'Secure US IP access for municipal portals' }
      ]
    },
    {
      id: 'ipermit-permitting',
      client: 'iPermit',
      name: 'iPermit — Permitting',
      audioUrl: 'assets/onboarding-audio/mod4_client_ipermit_perm.mp3',
      fallbackAudioUrl: 'assets/onboarding-audio/mod4_client_ipermit.mp3',
      mediaType: 'audio/mpeg',
      voice: 'Alnilam',
      script: 'Welcome to your iPermit Permitting track. Your focus is verifying city licensing, CF1R, LOA, and site plan completeness before filing accurately inside municipal portals via Solari WireGuard US VPN.',
      channels: ['#general', '#announcements', '#attendance', '#ipermit-ops', '#permitting'],
      kpis: [
        'First-pass submission accuracy >= 98%',
        'Same-day proof capture uploaded to iPermit Pro',
        '15–30 min escalation SLA on missing licenses or portal blocks',
        'Clean EOD submission summary before clock-out'
      ],
      expectations: [
        'Verify CSLB, Workers Comp, city business license, CF1R/LOA, and site plans before submitting in any municipal portal.',
        'Always connect to Solari WireGuard US VPN before opening US-gated city portals (eTRAKiT, Accela, Village Beverly Hills).',
        'Capture submission confirmation receipts immediately and log exact status + proof in iPermit Pro and Zoho CRM.',
        'Never guess missing contractor info — flag Needs Attention clearly and escalate blockers early with Job # and city name.'
      ],
      tools: [
        { icon: '🏛', name: 'Operations Hub (Permit Application)', purpose: 'Queue tracking, Digital Site Plan Studio & Gemini Auto-Draw' },
        { icon: '🛡', name: 'Solari WireGuard US VPN', purpose: 'Mandatory US IP for municipal portals' },
        { icon: '📋', name: 'Airtable Codebook', purpose: 'Jurisdiction filing rules & fee tables' },
        { icon: '🏠', name: 'iPermit Pro Portal', purpose: 'Permit packet intake & proof upload' },
        { icon: '💼', name: 'Zoho CRM', purpose: 'Contractor communication & ticket updates' },
        { icon: '🌍', name: 'Google Earth / Site Plan PDF', purpose: 'Aerial setback measurement & change-out plans' }
      ]
    },
    {
      id: 'ipermit-invoicing',
      client: 'iPermit',
      name: 'iPermit — Invoicing',
      audioUrl: 'assets/onboarding-audio/mod4_client_ipermit_inv.mp3',
      fallbackAudioUrl: 'assets/onboarding-audio/mod4_client_ipermit.mp3',
      mediaType: 'audio/mpeg',
      voice: 'Alnilam',
      script: 'Welcome to your iPermit Invoicing track. You ensure every QuickBooks invoice number, permit fee receipt, and Zoho billing record reconciles cleanly within same-day SLA and posts accurately to the daily EOD report.',
      channels: ['#general', '#announcements', '#attendance', '#ipermit-ops', '#invoicing'],
      kpis: [
        'Same-day billing reconciliation SLA',
        '5-minute AHT complexity target (avg Invoices/Hr)',
        'QA billing accuracy >= 99% (zero fee mismatches)',
        'Auto-verified EOD report dispatched on clock-out'
      ],
      expectations: [
        'Cross-check every QB Invoice #, customer company name, municipal permit fee receipt, and Fees-in-Ext flag before marking Invoiced.',
        'Maintain a steady processing pace while adhering strictly to the 5-minute AHT SLA complexity guideline.',
        'Move any fee mismatch, missing receipt, or duplicate billing item straight to Hold / Flagged with concise factual notes.',
        'Keep the Operations Hub locked Pacific Date tracker accurate so the automated EOD report matches your daily output.'
      ],
      tools: [
        { icon: '🧾', name: 'Operations Hub (Invoice)', purpose: 'QB Inv #, Fee tracking & automated EOD logging' },
        { icon: '💵', name: 'QuickBooks Online', purpose: 'Invoice creation, verification & fee reconciliation' },
        { icon: '💼', name: 'Zoho CRM / Books', purpose: 'Customer records, billing status & external notes' },
        { icon: '🏠', name: 'iPermit Pro Portal', purpose: 'Permit fee receipts & completed job proofs' },
        { icon: '📊', name: 'Solari Client Reporting', purpose: 'Real-time Invoices/Hr, AHT & daily breakdown' },
        { icon: '💬', name: 'Rocket.Chat (#invoicing)', purpose: 'Rapid discrepancy escalation & team coordination' }
      ]
    },
    {
      id: 'ipermit-mailing',
      client: 'iPermit',
      name: 'iPermit — Mailing & CF1R',
      audioUrl: 'assets/onboarding-audio/mod4_client_ipermit_mailing.mp3',
      fallbackAudioUrl: 'assets/onboarding-audio/mod4_client_ipermit.mp3',
      mediaType: 'audio/mpeg',
      voice: 'Alnilam',
      script: 'Welcome to your iPermit Mailing and CF1R track. You handle HVAC CHEERS CF1R processing, Non-HVAC manual routing, and complete homeowner mailing packet dispatches with precision.',
      channels: ['#general', '#announcements', '#attendance', '#ipermit-ops', '#mailing'],
      kpis: [
        'Complete CF1R + CIF + Master Packet accuracy >= 98%',
        'Clean tracking of Digital Email vs. Physical Mailout (PaperCut)',
        'Accurate OTC (Waiting for OG) vs. Online / Digital tagging',
        'Daily EOD log completed before clock-out'
      ],
      expectations: [
        'Distinguish clearly between HVAC CF1R (CHEERS), Non-HVAC Manual CF1R, and Mailing Packet Dispatch sub-workflows.',
        'Apply excluded/skipped filters accurately (Wall Furnace Only, Mobile Home, Cisco Mechanical Filter, Commercial requiring mgmt approval).',
        'For OTC permits awaiting original signatures, mark Waiting for OG and document skip reasons clearly so the office attaches the OG.',
        'Escalate CHEERS login errors, PaperCut printer holds, or missing equipment model numbers within 15–30 minutes.'
      ],
      tools: [
        { icon: '✉️', name: 'Operations Hub (Mailing)', purpose: 'CF1R & Mailing Packet tracking and EOD logging' },
        { icon: '⚡', name: 'CHEERS Registry', purpose: 'HVAC CF1R generation, signing & uploads' },
        { icon: '🖨', name: 'PaperCut Print Portal', purpose: 'Physical mailout & CIF packet printing' },
        { icon: '🏠', name: 'iPermit Pro Portal', purpose: 'Master packet uploads & permit status sync' },
        { icon: '💼', name: 'Zoho CRM', purpose: 'Homeowner email delivery & contractor follow-ups' },
        { icon: '💬', name: 'Rocket.Chat (#mailing)', purpose: 'Runner routing & printer hold escalations' }
      ]
    },
    {
      id: 'ipermit-supervisor',
      client: 'iPermit',
      name: 'iPermit — Supervisor / Team Lead',
      audioUrl: 'assets/onboarding-audio/mod4_client_supervisor.mp3',
      fallbackAudioUrl: 'assets/onboarding-audio/mod4_client_ipermit.mp3',
      mediaType: 'audio/mpeg',
      voice: 'Alnilam',
      script: 'Welcome to your iPermit Supervisor and Team Lead track. You lead daily SLA adherence, coach agents from live QA and reporting metrics, approve timecards and OT requests accurately, and serve as our frontline escalation owner.',
      channels: ['#general', '#announcements', '#attendance', '#ipermit-ops', '#leaders', '#finalinspection', '#permitting', '#invoicing'],
      kpis: [
        'Team QA average >= 97% & zero unaddressed Level 2/3 flags',
        'Timely approval of Timesheets, OT Requests & Leave filings before cut-off',
        'Same-shift resolution / escalation of agent blockers & client feedback',
        'Accurate shift attendance, outage coverage & EOD reporting'
      ],
      expectations: [
        'Monitor live team presence, over-break blinking alerts, and outage notices in #attendance and WFM Timeclock Live Status.',
        'Review Schedule Drill-Down, Approve/Delete OT requests responsibly, and clear pending timecards ahead of every semi-monthly payroll cut-off.',
        'Audit agent workflows inside Client Reporting (AHT, Jobs/Hr, Aging 24–48h buckets, Guidebook Alerts) and run documented coaching huddles.',
        'Model RA 10173 security discipline, handle client escalations calmly with verified facts, and partner with HR on NTE/PIP documentation.'
      ],
      tools: [
        { icon: '✅', name: 'Approval Center & Timecards', purpose: 'Cut-off reviews, OT approvals & Schedule Drill-Down' },
        { icon: '📊', name: 'Client Reporting Suite', purpose: 'Cross-workflow KPIs, Aging SLA & EOD digests' },
        { icon: '📅', name: 'WFM Schedules & Live Status', purpose: 'Active shifts, coverage & attendance monitoring' },
        { icon: '🎓', name: 'AI Interview & Onboarding Studios', purpose: 'Scorecard reviews & new-hire readiness verification' },
        { icon: '📋', name: 'Airtable Codebook & Zoho CRM', purpose: 'Escalation verification & guidebook exception updates' },
        { icon: '💬', name: 'Rocket.Chat (#leaders)', purpose: 'Executive escalations, outages & daily handoffs' }
      ]
    },
    {
      id: 'ipermit-general',
      client: 'iPermit',
      name: 'iPermit — General Operations',
      audioUrl: 'assets/onboarding-audio/mod4_client_ipermit.mp3',
      fallbackAudioUrl: 'assets/onboarding-audio/mod4_client_ipermit.mp3',
      mediaType: 'audio/mpeg',
      voice: 'Alnilam',
      script: 'Welcome to the final module. Here is what sets top-performing Solari VAs apart when supporting our US client iPermit: US Pacific Time discipline, SOP and Airtable codebook accuracy, early escalation, and clean daily EOD summaries.',
      channels: ['#general', '#announcements', '#attendance', '#ipermit-ops'],
      kpis: [
        'QA Accuracy >= 97%',
        '5–10 min Rocket.Chat responsiveness SLA',
        '15–30 min blocker escalation SLA',
        'Daily EOD log submitted before clock-out'
      ],
      expectations: [
        'US Pacific Time (PT) discipline and crisp, polite, proactive US-client communication across email, calls, and notes.',
        '100% SOP & Airtable Codebook accuracy — never guess addresses, inspection dates, contractor notes, or confirmation numbers.',
        'Ownership & Early Escalation: flag portal blocks, missing docs, or frustrated callers early with complete facts instead of letting jobs stall.',
        'Follow RA 10173 data privacy and WireGuard US VPN protocols across every assigned portal.'
      ],
      tools: [
        { icon: '🎯', name: 'Solari Operations Hub', purpose: 'Daily queue processing, SLA timer & EOD logs' },
        { icon: '📋', name: 'Airtable Codebook', purpose: 'Client SOP rules & jurisdiction notes' },
        { icon: '🏠', name: 'iPermit Pro Portal', purpose: 'Core job intake & proof records' },
        { icon: '💼', name: 'Zoho CRM', purpose: 'Customer & contractor updates' },
        { icon: '📞', name: 'RingCentral', purpose: 'US business phone & SMS' },
        { icon: '🛡', name: 'Solari WireGuard US VPN', purpose: 'Protected US portal access' }
      ]
    },
    {
      id: 'solari-general',
      client: 'Solari Staffing',
      name: 'General Solari (Internal / Non-Client)',
      audioUrl: 'assets/onboarding-audio/mod4_client_solari_general.mp3',
      fallbackAudioUrl: 'assets/onboarding-audio/mod4_client_ipermit.mp3',
      mediaType: 'audio/mpeg',
      voice: 'Alnilam',
      script: 'Welcome to Solari Staffing! As part of our core internal team, your reliability, RA 10173 data privacy discipline, proactive Rocket.Chat communication, and accurate Solari ERP records keep every client operation running smoothly.',
      channels: ['#general', '#announcements', '#attendance'],
      kpis: [
        'Shift adherence & timely Solari ERP timekeeping',
        '5–10 min Rocket.Chat responsiveness during active shift',
        '100% RA 10173 confidentiality & clean-desk compliance',
        'Clear daily EOD updates before clock-out'
      ],
      expectations: [
        'Maintain strict US/PH shift adherence, accurate Solari ERP timekeeping (non-billable internal workflows), and proactive Rocket.Chat availability.',
        'Follow documented SOPs, protect confidential employee and client data under RA 10173, and never share PII with unauthorized AI tools.',
        'Escalate operational blockers early with clear facts within 15–30 minutes instead of stalling silently.',
        'Deliver clean daily EOD summaries and keep backup internet/power plans ready.'
      ],
      tools: [
        { icon: '🏠', name: 'Solari ERP Home & WFM', purpose: 'Timeclock, PTO/SL requests, schedules & payslips' },
        { icon: '💬', name: 'Rocket.Chat Workspace', purpose: 'Real-time team chat, #attendance & video calls' },
        { icon: '📚', name: 'Client Hub · Workflow Resources', purpose: 'Company SOPs, playbooks & training materials' },
        { icon: '📄', name: 'Google Workspace', purpose: 'Internal docs, sheets & official email' },
        { icon: '🛡', name: 'Dedicated Work Chrome Profile', purpose: 'Isolated work logins & RA 10173 compliance' },
        { icon: '🔒', name: 'Cloudflare / Clerk SSO', purpose: 'Secure account sign-in & access control' }
      ]
    }
  ];

  var ERP_WALKTHROUGH_SLIDES = [
    {
      id: 'home',
      pill: '1. Home',
      title: 'Home Dashboard · Multi-Timezone Clocks, Announcements & Leave Credits',
      image: 'assets/onboarding-erp/slide1.png',
      viewPath: 'Home',
      caption: 'Start every shift from Home: check PT / ET / CT / PHT clocks simultaneously, click "Select a Workflow & Clock In", review pinned Announcements, and track your PTO (3h/cycle) & Sick Leave (1.5h/cycle) accruals.',
      highlights: [
        'Indigo Hero Card with instant "Select a Workflow & Clock In" button',
        '4 synchronized live clocks (PT, ET, CT, PHT) for DST-safe alignment',
        'Announcement Board (Memos, RecruitCaster, ERP Releases, Executive)',
        'PTO & SL Accrual Credits card with "+ Request Leave" button'
      ]
    },
    {
      id: 'timeclock',
      pill: '2. Timeclock',
      title: 'Topbar Live Timeclock & Status ▾ Menu',
      image: 'assets/onboarding-erp/slide2.png',
      viewPath: 'Topbar · Live Status',
      caption: 'Your live shift timer stays pinned in the topbar across every screen. Switch cleanly between Work, Training, Coaching, Huddle, Paid/Unpaid Breaks, and Clock Out — Sentinel highlights over-break timers in blinking red.',
      highlights: [
        'Work, Training, Coaching & Huddle statuses tracked in real time',
        'Break (10m · Paid), Bio Break (5m · Paid), Lunch (1h · Unpaid or Billable)',
        'Clean neutral timer in Light & Dark Mode; blinking red alert only if over-break',
        'Confirmation modal guards against accidental Clock Out clicks'
      ]
    },
    {
      id: 'workspace',
      pill: '3. Workspace',
      title: 'Agent Workspace & Client Hub',
      image: 'assets/onboarding-erp/slide3.png',
      viewPath: 'Agent Workspace → Operations Hub',
      caption: 'Access your assigned queue from Agent Workspace alongside Client Hub tools (FI02 Simulation, Quick Links, Workflow Resources, Reporting). In Final Inspection, follow the 3-step form, Live Airtable Guidebook alerts, and 4 QA checks.',
      highlights: [
        'Auto-collapsing sidebar maximizes 2-pane edge-to-edge workspace width',
        'Live SLA Monitor pill & Follow-Ups count stay visible in the slim topbar',
        'Live Airtable Guidebook Scanner pins Critical alerts with 1-click fixes',
        '4 mandatory QA checkboxes verified before saving any scheduled job'
      ]
    },
    {
      id: 'timesheets',
      pill: '4. Timesheets & OT',
      title: 'WFM → Timesheets, 40-Hour Lock & Apply OT',
      image: 'assets/onboarding-erp/slide4.png',
      viewPath: 'WFM → Timesheets',
      caption: 'Review your Mon–Sun weekly cycle and My Approved Timesheet Summary. Agent regular billable hours are capped at 40 hours/week; submit excess hours (>8h/day or >40h/week) using Apply OT, or withdraw anytime with Cancel OT Request.',
      highlights: [
        'Billability is automatic: Agents = Billable, all other roles = Non-Billable',
        'My Approved Timesheet Summary (Approved Shifts, Net Hrs, 8h-Cap Billable)',
        '40-hour weekly billable lock with approved OT exemption',
        '"+ Apply OT" pre-fills eligible excess hours; "Cancel OT Request" withdraws'
      ]
    },
    {
      id: 'payroll',
      pill: '5. Payroll',
      title: 'Payroll Cut-Off, Deductions & Auto-Emailed Payslip',
      image: 'assets/onboarding-erp/slide5.png',
      viewPath: 'HR Hub → Payroll / Payslip',
      caption: 'Your first cut-off is prorated from your Training / Start Date. Est. Cut-off Payout includes approved regular & approved OT hours only, shows absence/tardiness adjustments clearly, and emails a downloadable PDF paystub upon Final Approval.',
      highlights: [
        'First cut-off payout prorated from official Training / Start Date',
        'Approved regular hours + approved OT only (pending punches excluded)',
        'Absences & 10–15 min lates/undertime listed under Deductions & Adjustments',
        'Branded Solari PDF payslip with RA 10173 privacy footer emailed automatically'
      ]
    }
  ];

  var DEFAULT_TEMPLATE = {
    policyVersion: '2026.12-v2',
    baseMedia: {
      welcome_intro: {
        key: 'welcome_intro',
        label: '1a. Welcome Intro',
        url: 'assets/onboarding-audio/welcome_intro.mp3',
        mediaType: 'audio/mpeg',
        voice: 'Alnilam',
        script: 'Welcome to Solari Staffing, and congratulations on joining the team! Over the next four short modules, I will walk you through everything you need for a smooth Day 1: our WFH policies and sanctions, your 5 requirements, the real Solari ERP interface, and your exact role expectations.'
      },
      mod1_company_policy: {
        key: 'mod1_company_policy',
        label: '1b. WFH Policies & Sanctions Grid',
        url: 'assets/onboarding-audio/mod1_company_policy.mp3',
        mediaType: 'audio/mpeg',
        voice: 'Alnilam',
        script: 'At Solari Staffing, our remote professionals power US business operations every single day. Review all 7 WFH policies below — including our 10-minute outage protocol, DST time-zone alignment, RA 10173 device & AI safety rules, 5–10 minute chat SLA, PTO/SL accrual rules, and the Level 1–3 Sanctions Grid where AWOL is 2+ consecutive no-call/no-show shifts.'
      },
      mod2_requirements_intro: {
        key: 'mod2_requirements_intro',
        label: 'Module 2 · 5 Required Onboarding Items',
        url: 'assets/onboarding-audio/mod2_requirements_intro.mp3',
        mediaType: 'audio/mpeg',
        voice: 'Alnilam',
        script: 'Now let us get your employee profile and payout details ready. Submit your 5 mandatory items: Valid Government ID with Address, 2x2 ID Picture (used for ERP & Rocket.Chat), Wise Account payout details, Complete Residential Address, and Active PH Mobile Number with backup ISP/power info.'
      },
      mod3_erp_walkthrough: {
        key: 'mod3_erp_walkthrough',
        label: 'Module 3 · Solari ERP 5-Slide Walkthrough',
        url: 'assets/onboarding-audio/mod3_erp_walkthrough.mp3',
        mediaType: 'audio/mpeg',
        voice: 'Alnilam',
        script: 'Let us take a visual tour of the real Solari ERP across 5 screens: Home Dashboard & Leave Credits, Topbar Live Timeclock & Status menu, Agent Workspace & Client Hub, WFM Timesheets & Apply OT, and Payroll Cut-Off & Auto-Emailed Payslips. Click through all 5 screens to unlock Module 4.'
      },
      outro_complete: {
        key: 'outro_complete',
        label: 'Completion Outro',
        url: 'assets/onboarding-audio/outro_complete.mp3',
        mediaType: 'audio/mpeg',
        voice: 'Alnilam',
        script: 'Awesome work! You have completed all four Solari Staffing onboarding modules. HR is reviewing your requirements, and once approved your Solari ERP login and Rocket.Chat account will be activated automatically and sent to your email.'
      }
    },
    policyCards: [
      { id: 'workspace', title: '1. Dedicated WFH Workspace & Audio Hygiene', summary: 'Work from a quiet, enclosed, distraction-free desk with reliable lighting, a noise-canceling headset with clear microphone audio, and a professional call environment free of background noise (TV, pets, traffic, or household chatter) during all US calls and huddles.' },
      { id: 'outage', title: '2. Power, Internet Redundancy & 10-Min Outage Protocol', summary: 'Maintain a backup ISP (e.g., mobile hotspot/prepaid fiber) and backup power plan (UPS/power station). If a power or internet outage hits during shift: (1) notify #attendance AND your Supervisor within 10 minutes, (2) switch your Solari ERP status OFF "Work" immediately, and (3) give at least 2 hours advance notice for planned emergencies.' },
      { id: 'dst', title: '3. Shift Adherence, US Time Zones (DST) & Holiday Alignment', summary: 'Solari operates on US client schedules (Pacific Time / Eastern Time). Shifts adjust automatically with US Daylight Saving Time (DST) transitions and follow the US client holiday calendar posted in Solari ERP. Clock in on time, take scheduled breaks accurately, and verify your PT/PHT dual clocks on the Home Dashboard daily.' },
      { id: 'security', title: '4. Device Security, Clean Desk & AI Safety (RA 10173)', summary: 'Strictly uphold the Philippine Data Privacy Act of 2012 (Republic Act No. 10173). Use a dedicated Work Chrome Profile, keep Solari WireGuard US VPN enabled for gated portals, lock your screen whenever stepping away (clean desk policy), NEVER save client files to personal drives/phones, and NEVER paste client PII, addresses, phone numbers, or login details into unauthorized public AI tools.' },
      { id: 'comms', title: '5. Proactive Communication SLA & "No Silent Stalling"', summary: 'Keep Rocket.Chat active and unmuted during shift hours: acknowledge messages within 5–10 minutes. Never stall silently on a blocker or portal issue — escalate clearly with facts (Job #, error screenshot, city/portal) within 15–30 minutes. Submit your daily workflow / EOD summary before clocking out.' },
      { id: 'pto', title: '6. PTO & Sick Leave Accrual Policy', summary: 'Aligned with your Solari ERP Home & HR credits: Paid Time Off (PTO) accrues 3 hours per pay cycle up to a 56-hour maximum balance and requires at least 14 days advance notice for approval. Sick Leave (SL) accrues 1.5 hours per pay cycle up to a 40-hour maximum balance with immediate notice before shift. Both PTO and SL are non-carryover and non-cashout.' },
      { id: 'exclusivity', title: '7. Shift Exclusivity, Timekeeping Integrity & Non-Solicitation', summary: '100% of your focus during paid Solari hours belongs exclusively to your assigned role — no moonlighting, second jobs, or side client work on shift. Zero tolerance for time-clock fraud, buddy punching, or mouse jigglers/auto-clickers, and never solicit direct work or bypass Solari with any active or former client. AWOL is defined as 2+ consecutive no-call/no-show shifts.' }
    ],
    sanctionsGrid: [
      { level: 'Level 1 — Minor', color: 'amber', examples: 'Isolated tardiness, missed EOD log, minor SOP documentation slip, brief >10 min Rocket.Chat reply delay.', action: 'Documented Coaching & Verbal Warning with immediate corrective action plan.' },
      { level: 'Level 2 — Moderate', color: 'orange', examples: 'Repeated tardiness or absences, missing the 10-min outage / 2-hr notice protocol, failing to switch ERP off Work during outage, recurring QA/SOP misses, unapproved break overruns.', action: 'Formal Written Warning / Notice to Explain (NTE), Performance Improvement Plan (PIP), or Unpaid Suspension.' },
      { level: 'Level 3 — Severe (Zero Tolerance)', color: 'red', examples: 'Time-clock fraud / mouse jigglers, moonlighting during paid Solari hours, AWOL (2+ consecutive no-call/no-show shifts), client data / RA 10173 breach, pasting client PII into unauthorized public AI tools, credential sharing, non-solicitation breach.', action: 'Immediate Preventive Suspension and Termination following Due Process Notice to Explain (NTE).' }
    ],
    mod1Quiz: [
      {
        id: 'm1q1',
        question: 'Your home internet disconnects suddenly halfway through your US shift. What is the exact Solari 10-minute Outage Protocol?',
        options: [
          'Wait 30 minutes to see if Wi-Fi comes back before messaging anyone, keeping ERP status on Work',
          'Notify #attendance and your Supervisor within 10 minutes via backup data, and immediately switch your Solari ERP status OFF Work',
          'Clock out silently and explain everything in your EOD email at the end of the week'
        ],
        correctIndex: 1
      },
      {
        id: 'm1q2',
        question: 'Which statement accurately matches Solari Staffing’s PTO & Sick Leave Accrual Policy?',
        options: [
          'PTO accrues 3 hrs/cycle (max 56h, 14 days advance notice); SL accrues 1.5 hrs/cycle (max 40h, immediate notice); both are non-carryover and non-cashout',
          'PTO accrues 8 hrs/cycle with same-day notice, and all unused credits automatically convert to cash every December',
          'PTO and Sick Leave share a single 80-hour pool that rolls over indefinitely year to year'
        ],
        correctIndex: 0
      },
      {
        id: 'm1q3',
        question: 'Which combination lists ONLY Level 3 (Zero-Tolerance) violations at Solari Staffing?',
        options: [
          'An isolated 5-minute tardiness and forgetting to pin a quick link in Chrome',
          'Asking a Supervisor for help after 20 minutes on a stuck permit portal',
          'AWOL (2+ consecutive no-call/no-show shifts), pasting client PII into an unauthorized public AI tool, or using a mouse jiggler / moonlighting on shift'
        ],
        correctIndex: 2
      }
    ],
    erpWalkthroughSlides: ERP_WALKTHROUGH_SLIDES,
    clientTracks: DEFAULT_CLIENT_TRACKS
  };

  var DEMO_SIGNED_POSITIONS = {
    'ipermit-final-inspection': {
      positionTitle: 'Final Inspections Scheduler',
      roleLevel: 'Agent',
      client: 'iPermit',
      workflow: 'Final Inspection',
      manager: 'Johnle Mansueto',
      shiftSchedule: 'Mon–Fri · 8:00 AM – 5:00 PM PT (12:00 AM – 9:00 AM PHT)',
      startDate: '2026-12-28',
      monthlyCompensation: 30000,
      internetStipendAmount: 2000
    },
    'ipermit-permitting': {
      positionTitle: 'Permit Application Specialist',
      roleLevel: 'Agent',
      client: 'iPermit',
      workflow: 'Permit Application',
      manager: 'Johnle Mansueto',
      shiftSchedule: 'Mon–Fri · 8:00 AM – 5:00 PM PT (12:00 AM – 9:00 AM PHT)',
      startDate: '2026-12-28',
      monthlyCompensation: 30000,
      internetStipendAmount: 2000
    },
    'ipermit-invoicing': {
      positionTitle: 'Billing & Invoicing Specialist',
      roleLevel: 'Agent',
      client: 'iPermit',
      workflow: 'Invoice',
      manager: 'JP Zapanta',
      shiftSchedule: 'Mon–Fri · 8:00 AM – 5:00 PM PT (12:00 AM – 9:00 AM PHT)',
      startDate: '2026-12-28',
      monthlyCompensation: 30000,
      internetStipendAmount: 2000
    },
    'ipermit-mailing': {
      positionTitle: 'Mailing & CF1R Specialist',
      roleLevel: 'Agent',
      client: 'iPermit',
      workflow: 'Mailing',
      manager: 'Johnle Mansueto',
      shiftSchedule: 'Mon–Fri · 8:00 AM – 5:00 PM PT (12:00 AM – 9:00 AM PHT)',
      startDate: '2026-12-28',
      monthlyCompensation: 30000,
      internetStipendAmount: 2000
    },
    'ipermit-supervisor': {
      positionTitle: 'Operations Supervisor / Team Lead',
      roleLevel: 'Supervisor',
      client: 'iPermit',
      workflow: 'All iPermit Workflows',
      manager: 'JP Zapanta',
      shiftSchedule: 'Mon–Fri · 8:00 AM – 5:00 PM PT (Flexible Lead Coverage)',
      startDate: '2026-12-28',
      monthlyCompensation: 48000,
      internetStipendAmount: 2000
    },
    'ipermit-general': {
      positionTitle: 'iPermit Operations Specialist',
      roleLevel: 'Agent',
      client: 'iPermit',
      workflow: 'General Operations',
      manager: 'JP Zapanta',
      shiftSchedule: 'Mon–Fri · 8:00 AM – 5:00 PM PT',
      startDate: '2026-12-28',
      monthlyCompensation: 30000,
      internetStipendAmount: 2000
    },
    'solari-general': {
      positionTitle: 'Solari Operations Coordinator',
      roleLevel: 'Agent',
      client: 'Solari Staffing',
      workflow: 'Internal Operations',
      manager: 'JP Zapanta',
      shiftSchedule: 'Mon–Fri · 9:00 AM – 6:00 PM PHT / Flex US Overlap',
      startDate: '2026-12-28',
      monthlyCompensation: 28000,
      internetStipendAmount: 2000
    }
  };

  var STARTER_QA_CHIPS = {
    1: [
      'What is the 10-min outage protocol?',
      'How do PTO and Sick Leave accrue?',
      'What counts as AWOL?'
    ],
    2: [
      'Which Government IDs are accepted?',
      'Where is my 2x2 photo used?',
      'Is my Wise password ever needed?'
    ],
    3: [
      'How does the 40-hour billable lock work?',
      'How do I apply for or cancel OT?',
      'When do I receive my PDF payslip?'
    ],
    4: [
      'What tools do I use on Day 1?',
      'Which Rocket.Chat channels will I join?',
      'What is the escalation SLA for blockers?'
    ],
    5: [
      'When will my ERP & Rocket.Chat activate?',
      'Who do I email if I need help before Day 1?'
    ]
  };

  var GEMINI_VOICES = [
    { id: 'Alnilam', label: 'Alnilam — Firm Authoritative Male (Default)' },
    { id: 'Orus', label: 'Orus — Crisp Corporate Male' },
    { id: 'Charon', label: 'Charon — Warm Informative Male' },
    { id: 'Sulafat', label: 'Sulafat — Warm Professional Female' },
    { id: 'Kore', label: 'Kore — Clear Corporate Female' }
  ];

  function inferClientTrackForCandidate(cand, req) {
    var roleText = [
      cand && cand.contract && cand.contract.roleTitle,
      req && req.title,
      cand && cand.roleApplied
    ].join(' ').toLowerCase();
    var hay = [
      cand && cand.client,
      cand && cand.workflow,
      cand && cand.contract && cand.contract.client,
      cand && cand.contract && cand.contract.workflowName,
      req && req.client,
      req && req.assignedWorkflow,
      roleText
    ].join(' ').toLowerCase();
    var isIpermit = hay.indexOf('ipermit') !== -1 || hay.indexOf('permit') !== -1 || hay.indexOf('final inspection') !== -1 || hay.indexOf('invoic') !== -1 || hay.indexOf('mailing') !== -1;
    if (isIpermit && /(supervisor|team lead|ops lead|operations manager|manager)/.test(roleText)) return 'ipermit-supervisor';
    if (hay.indexOf('mailing') !== -1 || hay.indexOf('cf1r') !== -1) return 'ipermit-mailing';
    if (hay.indexOf('final inspection') !== -1 || hay.indexOf('fi02') !== -1) return 'ipermit-final-inspection';
    if (hay.indexOf('invoic') !== -1 || hay.indexOf('billing') !== -1) return 'ipermit-invoicing';
    if (hay.indexOf('permit') !== -1 && isIpermit) return 'ipermit-permitting';
    if (isIpermit) return 'ipermit-general';
    return 'solari-general';
  }

  function getDefaultChannelsForTrack(trackId) {
    var found = DEFAULT_CLIENT_TRACKS.find(function (t) { return t.id === trackId; });
    return found ? found.channels.slice() : ['#general', '#announcements', '#attendance'];
  }

  Solari.OnboardingSeeds = {
    DEFAULT_TEMPLATE: DEFAULT_TEMPLATE,
    DEFAULT_CLIENT_TRACKS: DEFAULT_CLIENT_TRACKS,
    ERP_WALKTHROUGH_SLIDES: ERP_WALKTHROUGH_SLIDES,
    DEMO_SIGNED_POSITIONS: DEMO_SIGNED_POSITIONS,
    STARTER_QA_CHIPS: STARTER_QA_CHIPS,
    GEMINI_VOICES: GEMINI_VOICES,
    inferClientTrackForCandidate: inferClientTrackForCandidate,
    getDefaultChannelsForTrack: getDefaultChannelsForTrack
  };
})(window);
