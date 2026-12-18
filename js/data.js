(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var localTz = 'UTC';
  try {
    localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch (e) {
    localTz = 'UTC';
  }

  var TIMEZONES = [
    { id: localTz, label: 'Local Browser (' + localTz + ')' },
    { id: 'Asia/Manila', label: 'Manila / PHT (Asia/Manila)' },
    { id: 'America/Los_Angeles', label: 'Pacific / PST (America/Los_Angeles)' },
    { id: 'America/Chicago', label: 'Central / CST (America/Chicago)' },
    { id: 'America/Denver', label: 'Mountain / MST (America/Denver)' },
    { id: 'America/New_York', label: 'Eastern / EST (America/New_York)' },
    { id: 'Europe/London', label: 'London (Europe/London)' },
    { id: 'Europe/Berlin', label: 'Central Europe (Europe/Berlin)' },
    { id: 'Asia/Singapore', label: 'Singapore (Asia/Singapore)' },
    { id: 'Asia/Tokyo', label: 'Tokyo (Asia/Tokyo)' },
    { id: 'Australia/Sydney', label: 'Sydney (Australia/Sydney)' },
    { id: 'UTC', label: 'Coordinated Universal Time (UTC)' }
  ];

  var seenTz = {};
  var UNIQUE_TIMEZONES = TIMEZONES.filter(function (tz) {
    if (seenTz[tz.id]) return false;
    seenTz[tz.id] = true;
    return true;
  });

  var HOME_CLOCK_ZONES = [
    { id: 'Asia/Manila', code: 'PHT', label: 'Local PH Time' },
    { id: 'America/Los_Angeles', code: 'PST', label: 'Pacific Time' },
    { id: 'America/Chicago', code: 'CST', label: 'Central Time' },
    { id: 'America/Denver', code: 'MST', label: 'Mountain Time' }
  ];

  var LOGIN_STATUSES = ['Work', 'Training', 'Coaching', 'Huddle'];

  var BREAK_TYPES = [
    { id: 'break-10', name: 'Break (10m)', expectedMinutes: 10, paid: true, description: 'Paid rest break (10 mins)' },
    { id: 'lunch-60', name: 'Lunch Break (1h)', expectedMinutes: 60, paid: false, description: 'Unpaid meal period (1 hour)' },
    { id: 'lunch-60-paid', name: 'Lunch Break (1h · Billable)', expectedMinutes: 60, paid: true, billable: true, description: 'Paid & billable meal period (1 hour)' },
    { id: 'bio-5', name: 'Bio Break (5m)', expectedMinutes: 5, paid: true, description: 'Quick paid bio break (5 mins)' }
  ];

  var CLIENTS = [
    {
      id: 'iPermit',
      name: 'iPermit',
      subtitle: 'Client Permitting & Inspection Workflows',
      status: 'Active',
      defaultBillable: true,
      defaultRate: 95,
      billingContact: 'ap@ipermit.example.com',
      accountOwner: 'Jordan Alvarez',
      renewalDate: '2027-03-14',
      slaTarget: '>= 97% Quality · 24h Turnaround',
      health: 'Healthy'
    }
  ];

  var PROJECTS = [
    { id: 'ipermit-final-inspection', client: 'iPermit', name: 'Final Inspection', defaultBillable: true, rate: 95, contractedFtes: 8 },
    { id: 'ipermit-auditing', client: 'iPermit', name: 'Auditing', defaultBillable: true, rate: 95, contractedFtes: 5 },
    { id: 'ipermit-invoice', client: 'iPermit', name: 'Invoice', defaultBillable: true, rate: 85, contractedFtes: 3 },
    { id: 'ipermit-mailing', client: 'iPermit', name: 'Mailing', defaultBillable: true, rate: 80, contractedFtes: 2 },
    { id: 'ipermit-permit-application', client: 'iPermit', name: 'Permit Application', defaultBillable: true, rate: 105, contractedFtes: 10 }
  ];

  var SOLARI_MANAGEMENT_WORKFLOWS = [
    { id: 'solari-mgmt-ops', client: 'Solari Management', name: 'Operations & Shift Oversight', defaultBillable: false, rate: 0, internal: true },
    { id: 'solari-mgmt-admin', client: 'Solari Management', name: 'Administrative Tasks', defaultBillable: false, rate: 0, internal: true },
    { id: 'solari-mgmt-coaching', client: 'Solari Management', name: 'Coaching & Performance 1:1', defaultBillable: false, rate: 0, internal: true },
    { id: 'solari-mgmt-training', client: 'Solari Management', name: 'Training & Calibration', defaultBillable: false, rate: 0, internal: true },
    { id: 'solari-mgmt-huddle', client: 'Solari Management', name: 'Team Huddle & Admin Sync', defaultBillable: false, rate: 0, internal: true },
    { id: 'solari-mgmt-hr', client: 'Solari Management', name: 'HR, Recruitment & Onboarding', defaultBillable: false, rate: 0, internal: true }
  ];

  var WORKSPACE_PLAYBOOKS = {
    'ipermit-final-inspection': {
      title: 'Final Inspection (Antigravity SOP)',
      sla: '1-Wk Advance Rule · <= 5.0m AHT',
      steps: [
        'Call Intake & Homeowner Verification: confirm Name, Address, Phone, Email & copy Job# / Permit#',
        'Job Verification & Airtable Codebook: audit City/Contractor notes, HERS status, Ladder, System Location & Gate Code',
        'Out-of-State & Portal Protocol: verify US WireGuard VPN for out-of-state portals (e.g., Lexington, MA OpenGov)',
        'Inspection Scheduling Compliance: confirm Preferred & Backup Dates (>=7 days advance) & site readiness before calling city',
        'Call Logging, Disposition & Follow-Up Alerts: upload proof FIRST, set Disposition + Call Tags, verify auto follow-up alerts'
      ]
    },
    'ipermit-invoice': {
      title: 'Invoice',
      sla: 'Same-Day Billing Reconciliation',
      steps: [
        'Reconcile municipal permit & review fee schedule',
        'Verify PO / work order reference and client billing contact',
        'Generate and transmit invoice packet in billing portal',
        'Log invoice number and remittance tracking status'
      ]
    },
    'ipermit-auditing': {
      title: 'Auditing',
      sla: '12+ Audits / Day · >= 99% Accuracy',
      steps: [
        'Audit parcel, owner, and contractor fields against local code',
        'Inspect required stamps, expirations, and attachment legibility',
        'Flag compliance defects or missing municipal forms',
        'Record Audit Pass or Exception Hold disposition'
      ]
    },
    'ipermit-mailing': {
      title: 'Mailing',
      sla: 'Same-Day Certified Dispatch',
      steps: [
        'Verify municipality street/PO Box destination & recipient desk',
        'Prepare certified mail / courier manifest & fee check enclosure',
        'Attach carrier tracking number to the permit case record',
        'Confirm dispatch timestamp in mailing queue'
      ]
    },
    'ipermit-permit-application': {
      title: 'Permit Application',
      sla: '15+ Files / Day · >= 98% First-Pass Rate',
      steps: [
        'Validate applicant entity, license numbers & site scope',
        'Populate municipal jurisdiction permit intake application',
        'Attach engineered drawings, COI, and authorization letters',
        'Submit packet and log official jurisdiction tracking # '
      ]
    }
  };

  var PTO_TYPES = [
    { id: 'vacation', label: 'Paid Time Off (PTO)', annualHours: 56, capDays: 7, ratePerCycle: 3, noticeDays: 14 },
    { id: 'sick', label: 'Sick Leave (SL)', annualHours: 40, capDays: 5, ratePerCycle: 1.5, noticeDays: 0 }
  ];

  var ACCESS_ROLES = [
    {
      id: 'Agent',
      name: 'Agent',
      badgeClass: 'role-agent',
      description: 'Standard frontline employee access for Home hub, Timeclock, own Timesheets, and PTO requests.',
      viewCount: 5,
      actionCount: 6,
      permissions: ['clock_self', 'take_breaks', 'request_pto', 'view_own_timesheet', 'view_own_alerts'],
      actions: [
        'Clock in & out via assigned workflows (Solari / iPermit workflows)',
        'Start & end paid or unpaid breaks and switch tasks mid-shift',
        'View Home hub, personal schedule, PTO credits, and own timesheets',
        'Submit PTO requests and receive previous-day total hours alerts'
      ],
      limitations: [
        'Cannot view other employees\' timesheets, schedules, or HR directory',
        'Cannot approve/decline PTO or timesheets or edit/delete historical shifts',
        'Cannot access Recruitment Hub, Pipeline CRM, Billables, Workorders, or Access Management'
      ]
    },
    {
      id: 'Supervisor',
      name: 'Supervisor',
      badgeClass: 'role-supervisor',
      description: 'Team Lead / Floor Support oversight for schedules, team timesheets, and daily agent hour digests.',
      viewCount: 7,
      actionCount: 10,
      permissions: [
        'clock_self', 'take_breaks', 'request_pto', 'view_own_timesheet', 'view_own_alerts',
        'view_team_timesheets', 'view_attendance', 'manage_schedules', 'approve_timesheets', 'dispatch_alerts', 'log_manual_shift'
      ],
      actions: [
        'All Agent actions plus WFM Schedules roster assignment across timezones',
        'View and approve/reject team logged timesheets and log manual shifts',
        'Dispatch previous-day total hours notifications and swap schedule coverage'
      ],
      limitations: [
        'Cannot view Est. billable revenue or client billing rates',
        'Cannot approve/decline PTO or edit Client CRM / Workorders',
        'Cannot edit employee directory profiles or access User Management'
      ]
    },
    {
      id: 'Manager',
      name: 'Manager',
      badgeClass: 'role-manager',
      description: 'Operations & Delivery Manager control over schedules, timesheet approvals, billables, revenue, and employee profiles.',
      viewCount: 11,
      actionCount: 17,
      permissions: [
        'clock_self', 'take_breaks', 'request_pto', 'view_own_timesheet', 'view_own_alerts',
        'view_team_timesheets', 'view_attendance', 'manage_schedules', 'approve_timesheets',
        'view_pto_team', 'approve_pto', 'edit_billable', 'view_revenue', 'log_manual_shift', 'delete_shift',
        'dispatch_alerts', 'view_employees', 'edit_employees', 'add_users', 'view_recruitment', 'manage_recruitment',
        'view_billables', 'view_crm'
      ],
      actions: [
        'Unrestricted Home team visibility, Schedules, Timesheet approvals, and Est. billable revenue',
        'Edit any employee profile, manage Recruitment requisitions/candidates & contracts',
        'Manage Client Profiles, Billables, and onboard directory users'
      ],
      limitations: [
        'Cannot grant or revoke Admin, Executive, Director, or CEO access levels',
        'Cannot sign executive Workorders or permanently purge User Management logins'
      ]
    },
    {
      id: 'Director',
      name: 'Director',
      badgeClass: 'role-director',
      description: 'Senior Operations Director with full org-wide team visibility, billable revenue analytics, CRM, and User Management access.',
      viewCount: 12,
      actionCount: 20,
      permissions: [
        'clock_self', 'take_breaks', 'request_pto', 'view_own_timesheet', 'view_own_alerts',
        'view_team_timesheets', 'view_attendance', 'manage_schedules', 'approve_timesheets',
        'view_pto_team', 'approve_pto', 'edit_billable', 'view_revenue', 'log_manual_shift', 'delete_shift',
        'dispatch_alerts', 'view_employees', 'edit_employees', 'view_recruitment', 'manage_recruitment',
        'post_announcements', 'view_crm', 'manage_crm', 'view_billables', 'view_workorders', 'manage_workorders',
        'view_access_management', 'add_users', 'revoke_users', 'manage_business_roles'
      ],
      actions: [
        'Org-wide Home presence, Est. billable revenue, Client Profiles, CRM, and Workorders',
        'Full Employee Profile editing, Recruitment contracts, and PTO/Timesheet approvals',
        'Open Access Level User Management to add/revoke users and assign operational roles'
      ],
      limitations: [
        'Cannot grant or revoke Admin or CEO system roles'
      ]
    },
    {
      id: 'Executive',
      name: 'Executive',
      badgeClass: 'role-executive',
      description: 'Executive Leadership visibility across org-wide revenue, active logins, Workorders, Recruitment, and User Management.',
      viewCount: 12,
      actionCount: 20,
      permissions: [
        'clock_self', 'take_breaks', 'request_pto', 'view_own_timesheet', 'view_own_alerts',
        'view_team_timesheets', 'view_attendance', 'manage_schedules', 'approve_timesheets',
        'view_pto_team', 'approve_pto', 'edit_billable', 'view_revenue', 'log_manual_shift', 'delete_shift',
        'dispatch_alerts', 'view_employees', 'edit_employees', 'view_recruitment', 'manage_recruitment',
        'post_announcements', 'view_crm', 'manage_crm', 'view_billables', 'view_workorders', 'manage_workorders',
        'view_access_management', 'add_users', 'revoke_users', 'manage_business_roles'
      ],
      actions: [
        'Exempt executive visibility of all logged-in employees, activities, and revenue KPIs',
        'Execute Workorders, approve leaves/timesheets, and govern operational roles',
        'Full access to Recruitment Hub, Client Profiles, Pipeline CRM, and User Management'
      ],
      limitations: [
        'Separation of duties: cannot purge Admin/CEO user profiles without Admin clearance'
      ]
    },
    {
      id: 'HR',
      name: 'HR',
      badgeClass: 'role-hr',
      description: 'People Operations governance for Employee Directory, Recruitment Hub, PTO, announcements, and onboarding.',
      viewCount: 10,
      actionCount: 15,
      permissions: [
        'clock_self', 'take_breaks', 'request_pto', 'view_own_timesheet', 'view_own_alerts',
        'view_attendance', 'view_pto_team', 'approve_pto', 'dispatch_alerts',
        'view_employees', 'edit_employees', 'view_recruitment', 'manage_recruitment', 'post_announcements',
        'view_access_management', 'add_users', 'revoke_users', 'manage_business_roles'
      ],
      actions: [
        'Full access to Employee Directory, profiles, compensation requests, and ESS audit trail',
        'Manage Recruitment Hub job requisitions and candidate interview stages',
        'Approve/decline PTO, post company announcements, onboard/revoke employees, and edit User Roles & Permissions'
      ],
      limitations: [
        'Cannot toggle client billable rates, edit CRM Pipeline deals, or approve client Workorders',
        'Cannot grant or revoke Admin or CEO system roles',
        'Cannot permanently purge user profiles (Admin only)'
      ]
    },
    {
      id: 'QA',
      name: 'QA',
      badgeClass: 'role-qa',
      description: 'Quality Assurance audit access to inspect workflows, timesheets, schedules, and QA sandbox tools.',
      viewCount: 7,
      actionCount: 8,
      permissions: [
        'clock_self', 'take_breaks', 'request_pto', 'view_own_timesheet', 'view_own_alerts',
        'view_team_timesheets', 'view_attendance', 'view_employees'
      ],
      actions: [
        'Audit team workflow selections, break deductions, schedules, and timesheet accuracy',
        'Inspect Employee Directory certifications & role profiles',
        'Run QA Test Bench fixtures and verification suite (in qa.html)'
      ],
      limitations: [
        'Read-only on team records: cannot approve PTO/timesheets or delete/edit shifts',
        'Cannot toggle billable flags, modify CRM deals, or modify Access Management'
      ]
    },
    {
      id: 'Admin',
      name: 'Admin',
      badgeClass: 'role-admin',
      description: 'Super Administrator with unrestricted control across WFM, HRIS, Client Management, and Access Management.',
      viewCount: 11,
      actionCount: 22,
      permissions: [
        'clock_self', 'take_breaks', 'request_pto', 'view_own_timesheet', 'view_own_alerts',
        'view_team_timesheets', 'view_attendance', 'manage_schedules', 'approve_timesheets',
        'view_pto_team', 'approve_pto', 'edit_billable', 'view_revenue', 'log_manual_shift', 'delete_shift',
        'dispatch_alerts', 'view_employees', 'edit_employees', 'view_recruitment', 'manage_recruitment',
        'post_announcements', 'view_crm', 'manage_crm', 'view_billables', 'view_workorders',
        'manage_workorders', 'view_access_management', 'add_users', 'revoke_users',
        'manage_all_roles', 'delete_users'
      ],
      actions: [
        'Full access to all Home, WFM, Employee Management, and Client Management modules',
        'Add users, grant/revoke any access level, and revoke/restore/delete profiles',
        'Create/manage Workorders, Pipeline CRM deals, Billables, and system resets'
      ],
      limitations: [
        'Safety guardrail: cannot revoke or delete the last active Admin profile'
      ]
    },
    {
      id: 'CEO',
      name: 'CEO',
      badgeClass: 'role-ceo',
      description: 'Executive visibility across org-wide revenue, CRM pipeline, Workorders, headcount, and business roles.',
      viewCount: 12,
      actionCount: 20,
      permissions: [
        'clock_self', 'take_breaks', 'request_pto', 'view_own_timesheet', 'view_own_alerts',
        'view_team_timesheets', 'view_attendance', 'manage_schedules', 'approve_timesheets',
        'view_pto_team', 'approve_pto', 'edit_billable', 'view_revenue', 'dispatch_alerts',
        'view_employees', 'edit_employees', 'view_recruitment', 'manage_recruitment', 'post_announcements',
        'view_crm', 'manage_crm', 'view_billables', 'view_workorders', 'manage_workorders',
        'view_access_management', 'add_users', 'manage_business_roles'
      ],
      actions: [
        'Full executive visibility across Pipeline CRM, Billables, Workorders, HRIS, and WFM',
        'Approve escalated PTO, execute/sign Workorders, and assign operational roles',
        'Add directory users and manage Agent through QA role assignments'
      ],
      limitations: [
        'Separation of duties: cannot grant/revoke Admin role or permanently delete user profiles',
        'Cannot delete historical shift audit records'
      ]
    }
  ];

  function createTimestampForDayOffset(dayOffset, hour, minute, timeZone) {
    var now = Date.now();
    var parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date(now));

    var map = {};
    parts.forEach(function (p) { map[p.type] = p.value; });
    var baseUtc = Date.UTC(Number(map.year), Number(map.month) - 1, Number(map.day) + dayOffset, hour, minute, 0);

    var tzParts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).formatToParts(new Date(baseUtc));
    var tzMap = {};
    tzParts.forEach(function (p) { tzMap[p.type] = p.value; });
    var h = Number(tzMap.hour) === 24 ? 0 : Number(tzMap.hour);
    var asIfUtc = Date.UTC(
      Number(tzMap.year),
      Number(tzMap.month) - 1,
      Number(tzMap.day),
      h,
      Number(tzMap.minute),
      Number(tzMap.second)
    );
    var offsetMs = asIfUtc - baseUtc;
    return baseUtc - offsetMs;
  }

  function dateKeyOffset(dayOffset, timeZone) {
    var ts = createTimestampForDayOffset(dayOffset, 12, 0, timeZone);
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(ts));
  }

  function createCleanState() {
    var defaultTz = 'America/Los_Angeles';
    return {
      version: 3,
      activeEmployeeId: 'emp-admin',
      selectedTimezone: defaultTz,
      workspaceRole: 'manager',
      rolePreview: null,
      theme: 'light',
      sidebarCollapsed: false,
      usdToPhpRate: 58.50,
      autoNotifyOnOpen: true,
      digestScheduleTime: '08:30',
      employees: [
        {
          id: 'emp-admin',
          employeeId: 'EMP-2026-0000',
          idAutoAssigned: true,
          firstName: 'JP',
          lastName: 'Zapanta',
          name: 'JP Zapanta',
          initials: 'JZ',
          role: 'Executive',
          roleDescription: 'Employee #1 · Executive leadership & full system administrator',
          roles: ['Executive', 'Admin'],
          status: 'Active',
          createdAt: Date.now(),
          company: 'Solari',
          department: 'Executive',
          location: 'Manila',
          country: 'Philippines',
          manager: '—',
          assignedClient: 'iPermit',
          assignedWorkflows: ['ipermit-permit-application', 'ipermit-auditing'],
          hireDate: dateKeyOffset(0, defaultTz),
          activeStartDate: dateKeyOffset(0, defaultTz),
          suspensionStart: '',
          suspensionEnd: '',
          suspensionReason: '',
          terminationDate: '',
          terminationReason: '',
          regularizationDate: 'N/A',
          positionStartDate: dateKeyOffset(0, defaultTz),
          originalHireDate: dateKeyOffset(0, defaultTz),
          seniorityDate: dateKeyOffset(0, defaultTz),
          workerType: 'Employee',
          employeeType: 'Regular',
          level: 'Executive',
          payType: 'Salary',
          exempt: 'Exempt',
          approvalCadence: 'Daily',
          timezone: defaultTz,
          scheduledStart: '09:00',
          billableRate: 0,
          hourlyRate: 0,
          compHourlyRate: 0,
          monthlyCompensation: 95000,
          billingCyclesWorked: 2,
          ptoAllowance: { vacation: 6, sick: 3, personal: 0 },
          notifyChannel: 'In-App + Email Notification',
          email: 'jp@solaristaffing.com',
          certifications: [],
          allocations: []
        },
        {
          id: 'emp-daryl',
          employeeId: 'EMP-2025-0000',
          idAutoAssigned: false,
          firstName: 'Daryl',
          lastName: 'Llorca',
          name: 'Daryl Llorca',
          initials: 'DL',
          role: 'CEO',
          roleDescription: 'Chief Executive Officer & Platform Governance',
          roles: ['CEO', 'Admin'],
          status: 'Active',
          createdAt: Date.now(),
          company: 'Solari Staffing',
          department: 'Executive',
          location: 'McAllen',
          country: 'United States',
          manager: 'Board',
          assignedClient: 'iPermit',
          assignedWorkflows: ['ipermit-permit-application'],
          hireDate: dateKeyOffset(0, defaultTz),
          activeStartDate: dateKeyOffset(0, defaultTz),
          suspensionStart: '',
          suspensionEnd: '',
          suspensionReason: '',
          terminationDate: '',
          terminationReason: '',
          regularizationDate: 'N/A',
          positionStartDate: dateKeyOffset(0, defaultTz),
          originalHireDate: dateKeyOffset(0, defaultTz),
          seniorityDate: dateKeyOffset(0, defaultTz),
          workerType: 'Employee',
          employeeType: 'Regular',
          level: 'Executive',
          payType: 'Salary',
          exempt: 'Exempt',
          approvalCadence: 'Monthly',
          timezone: 'America/Chicago',
          scheduledStart: '08:30',
          billableRate: 0,
          hourlyRate: 0,
          compHourlyRate: 0,
          monthlyCompensation: 95000,
          billingCyclesWorked: 2,
          ptoAllowance: { vacation: 6, sick: 3, personal: 0 },
          notifyChannel: 'In-App + Email Notification',
          email: 'daryl@solaristaffing.com',
          certifications: [],
          allocations: []
        }
      ],
      shifts: [],
      ptoRequests: [],
      schedules: [],
      scheduleSwaps: [],
      announcements: [],
      clientTools: [],
      compensationRequests: [],
      auditTrail: [],
      requisitions: [],
      candidates: [],
      contracts: [],
      workspaceLogs: [],
      simAttempts: [],
      chatChannels: [
        { id: 'ch-general', slug: 'general', name: 'general', description: 'Company-wide announcements and shift handoffs', topic: 'Company-Wide', isPrivate: false, source: 'solari', createdAt: Date.now() },
        { id: 'ch-leadership', slug: 'leadership', name: 'leadership', description: 'Supervisors, Managers, HR, and Leadership coordination', topic: 'Supervisors & Managers+', isPrivate: true, leadOnly: true, source: 'solari', createdAt: Date.now() }
      ],
      chatMessages: [],
      chatLastRead: {},
      slackImportHistory: [],
      crmStages: ['Lead In', 'Contact Made', 'Proposal Sent', 'Negotiation', 'Won', 'Lost'],
      crmDeals: [],
      workorders: [],
      customWorkflows: [],
      customClients: [],
      workflowOverrides: {},
      rolePermissionOverrides: {},
      deletedWorkflowIds: [],
      deletedShiftIds: [],
      deletedScheduleIds: [],
      deletedAnnouncementIds: [],
      timeclockModifications: [],
      payrollDisputes: [],
      notifications: [],
      monthlyBillableApprovals: {},
      excessHourApprovals: {},
      integrations: {},
      dismissedBannerKeys: {}
    };
  }

  function createSeedState(options) {
    if (!options || !options.withDemo) {
      return createCleanState();
    }
    var defaultTz = 'America/Los_Angeles';

    var employees = [
      {
        id: 'emp-maya',
        employeeId: '005089',
        firstName: 'Abigail',
        lastName: 'Rodrigo',
        name: 'Abigail Rodrigo',
        initials: 'AR',
        role: 'Data Entry Specialist',
        roleDescription: 'Data processing | prescription & customer support verification | invoice processing | order & procurement support | claims follow-up',
        roles: ['Agent'],
        status: 'Active',
        createdAt: Date.now() - 45 * 86400000,
        company: 'Fair Trade Outsourcing Philippines',
        department: 'Delivery',
        location: 'Iloilo',
        country: 'Philippines',
        manager: 'Jayvee Labordo',
        hireDate: '2022-05-12',
        regularizationDate: 'N/A',
        positionStartDate: '2023-07-25',
        originalHireDate: '2022-05-12',
        seniorityDate: '2022-05-12',
        workerType: 'Employee',
        employeeType: 'Regular',
        level: 'Individual Contributor',
        payType: 'Salary',
        exempt: 'Non-Exempt',
        approvalCadence: 'Daily (Override)',
        timezone: defaultTz,
        scheduledStart: '09:00',
        hourlyRate: 95,
        ptoAllowance: { vacation: 120, sick: 64, personal: 24 },
        notifyChannel: 'In-App + Desktop + Email Digest',
        email: 'abigail.rodrigo@fairtradeoutsourcing.com',
        certifications: ['HIPAA Annual Compliance (Valid 2026)', 'iPermit Tier-2 Auditing'],
        assignedClient: 'iPermit',
        assignedWorkflows: ['ipermit-permit-application', 'ipermit-auditing'],
        allocations: [
          { client: 'iPermit', workflow: 'Permit Application', pct: 60 },
          { client: 'iPermit', workflow: 'Auditing', pct: 40 }
        ]
      },
      {
        id: 'emp-jordan',
        employeeId: '007746',
        firstName: 'Jordan',
        lastName: 'Alvarez',
        name: 'Jordan Alvarez',
        initials: 'JA',
        role: 'Delivery Manager',
        roleDescription: 'Client onboarding, permit escalation queue management, and SLA compliance oversight',
        roles: ['Agent', 'Supervisor', 'Manager'],
        status: 'Active',
        createdAt: Date.now() - 90 * 86400000,
        company: 'Fair Trade Outsourcing, Inc.',
        department: 'Delivery',
        location: 'McAllen',
        country: 'United States',
        manager: 'Elena Vance',
        hireDate: '2024-08-12',
        regularizationDate: '2024-11-12',
        positionStartDate: '2025-01-15',
        originalHireDate: '2024-08-12',
        seniorityDate: '2024-08-12',
        workerType: 'Employee',
        employeeType: 'Regular',
        level: 'Manager',
        payType: 'Salary',
        exempt: 'Exempt',
        approvalCadence: 'Weekly',
        timezone: 'America/Chicago',
        scheduledStart: '09:00',
        hourlyRate: 110,
        ptoAllowance: { vacation: 120, sick: 64, personal: 24 },
        notifyChannel: 'In-App + Email Digest',
        email: 'jordan.alvarez@fairtradeoutsourcing.com',
        certifications: ['BPO Operations Leadership', 'HIPAA Compliance'],
        allocations: [
          { client: 'iPermit', workflow: 'Auditing', pct: 70 },
          { client: 'Solari', workflow: 'Manager', pct: 30 }
        ]
      },
      {
        id: 'emp-priya',
        employeeId: '004059',
        firstName: 'Priya',
        lastName: 'Nair',
        name: 'Priya Nair',
        initials: 'PN',
        role: 'QA & Operations Supervisor',
        roleDescription: 'Workforce schedule forecasting, quality calibration, and compliance audits',
        roles: ['Supervisor', 'QA'],
        status: 'Active',
        createdAt: Date.now() - 75 * 86400000,
        company: 'Fair Trade Outsourcing Philippines',
        department: 'Compliance',
        location: 'Manila - Remote',
        country: 'Philippines',
        manager: 'Elena Vance',
        hireDate: '2021-08-08',
        regularizationDate: '2021-11-08',
        positionStartDate: '2023-02-01',
        originalHireDate: '2021-08-08',
        seniorityDate: '2021-08-08',
        workerType: 'Employee',
        employeeType: 'Regular',
        level: 'Supervisor',
        payType: 'Salary',
        exempt: 'Non-Exempt',
        approvalCadence: 'Daily',
        timezone: 'Asia/Manila',
        scheduledStart: '09:00',
        hourlyRate: 90,
        ptoAllowance: { vacation: 120, sick: 64, personal: 24 },
        notifyChannel: 'In-App + Desktop',
        email: 'priya.nair@fairtradeoutsourcing.com',
        certifications: ['COPC Quality Auditor', 'ISO 9001 Internal Auditor'],
        allocations: [
          { client: 'iPermit', workflow: 'Final Inspection', pct: 80 },
          { client: 'Solari', workflow: 'BPO Business Practice', pct: 20 }
        ]
      },
      {
        id: 'emp-marcus',
        employeeId: '007683',
        firstName: 'Marcus',
        lastName: 'Reed',
        name: 'Marcus Reed',
        initials: 'MR',
        role: 'Technical Account Agent',
        roleDescription: 'Enterprise invoicing, mailing coordination, and client SLA reporting',
        roles: ['Agent'],
        status: 'Active',
        createdAt: Date.now() - 30 * 86400000,
        company: 'Fair Trade Outsourcing, Inc.',
        department: 'Enterprise Care',
        location: 'Accra',
        country: 'Ghana',
        manager: 'Jordan Alvarez',
        hireDate: '2025-10-20',
        regularizationDate: '2026-01-20',
        positionStartDate: '2025-10-20',
        originalHireDate: '2025-10-20',
        seniorityDate: '2025-10-20',
        workerType: 'Employee',
        employeeType: 'Regular',
        level: 'Individual Contributor',
        payType: 'Hourly',
        exempt: 'Non-Exempt',
        approvalCadence: 'Bi-Weekly',
        timezone: 'America/Los_Angeles',
        scheduledStart: '09:00',
        hourlyRate: 85,
        ptoAllowance: { vacation: 120, sick: 64, personal: 24 },
        notifyChannel: 'In-App + Email Digest',
        email: 'marcus.reed@fairtradeoutsourcing.com',
        certifications: ['Enterprise Billing Specialist'],
        allocations: [
          { client: 'iPermit', workflow: 'Invoice', pct: 100 }
        ]
      },
      {
        id: 'emp-samira',
        employeeId: '008753',
        firstName: 'Samira',
        lastName: 'Patel',
        name: 'Samira Patel',
        initials: 'SP',
        role: 'People Operations Lead',
        roleDescription: 'HRIS administration, PTO governance, recruitment pipeline, and employee onboarding',
        roles: ['HR', 'Manager'],
        status: 'Active',
        createdAt: Date.now() - 120 * 86400000,
        company: 'Fair Trade Outsourcing Philippines',
        department: 'Human Resources',
        location: 'Iloilo',
        country: 'Philippines',
        manager: 'Elena Vance',
        hireDate: '2022-01-10',
        regularizationDate: '2022-04-10',
        positionStartDate: '2024-03-01',
        originalHireDate: '2022-01-10',
        seniorityDate: '2022-01-10',
        workerType: 'Employee',
        employeeType: 'Regular',
        level: 'Manager',
        payType: 'Salary',
        exempt: 'Exempt',
        approvalCadence: 'Weekly',
        timezone: defaultTz,
        scheduledStart: '09:00',
        hourlyRate: 100,
        ptoAllowance: { vacation: 120, sick: 64, personal: 24 },
        notifyChannel: 'In-App + Email Digest',
        email: 'samira.patel@fairtradeoutsourcing.com',
        certifications: ['SHRM-CP', 'PH Labor Compliance'],
        allocations: [
          { client: 'iPermit', workflow: 'Auditing', pct: 100 }
        ]
      },
      {
        id: 'emp-daryl',
        employeeId: 'EMP-2025-0000',
        firstName: 'Daryl',
        lastName: 'Llorca',
        name: 'Daryl Llorca',
        initials: 'DL',
        role: 'CEO',
        roleDescription: 'Chief Executive Officer · Global delivery centers, Workorders, Pipeline CRM, and platform governance',
        roles: ['CEO', 'Admin'],
        status: 'Active',
        createdAt: Date.now() - 365 * 86400000,
        company: 'Solari Staffing',
        department: 'Executive',
        location: 'McAllen',
        country: 'United States',
        manager: 'Board',
        hireDate: '2020-01-01',
        regularizationDate: '2020-01-01',
        positionStartDate: '2020-01-01',
        originalHireDate: '2020-01-01',
        seniorityDate: '2020-01-01',
        workerType: 'Employee',
        employeeType: 'Regular',
        level: 'Executive',
        payType: 'Salary',
        exempt: 'Exempt',
        approvalCadence: 'Monthly',
        timezone: 'America/Chicago',
        scheduledStart: '08:30',
        hourlyRate: 150,
        ptoAllowance: { vacation: 160, sick: 64, personal: 32 },
        notifyChannel: 'In-App + Desktop + Email Digest',
        email: 'daryl@solaristaffing.com',
        certifications: ['Executive Sponsor — HIPAA & SOC2'],
        allocations: [
          { client: 'iPermit', workflow: 'Permit Application', pct: 100 }
        ]
      }
    ];

    var shifts = [
      {
        id: 'sh-maya-y1',
        employeeId: 'emp-maya',
        approvalStatus: 'Approved',
        clockInMs: createTimestampForDayOffset(-1, 8, 55, defaultTz),
        clockOutMs: createTimestampForDayOffset(-1, 17, 10, defaultTz),
        breaks: [
          {
            id: 'brk-1',
            typeId: 'break-10',
            name: 'Break (10m)',
            paid: true,
            startMs: createTimestampForDayOffset(-1, 10, 45, defaultTz),
            endMs: createTimestampForDayOffset(-1, 11, 0, defaultTz)
          },
          {
            id: 'brk-2',
            typeId: 'lunch-30',
            name: 'Lunch Break',
            paid: false,
            startMs: createTimestampForDayOffset(-1, 12, 30, defaultTz),
            endMs: createTimestampForDayOffset(-1, 13, 0, defaultTz)
          }
        ],
        segments: [
          {
            id: 'seg-1',
            projectId: 'ipermit-permit-application',
            billable: true,
            rate: 105,
            startMs: createTimestampForDayOffset(-1, 8, 55, defaultTz),
            endMs: createTimestampForDayOffset(-1, 13, 30, defaultTz),
            note: 'Municipal permit submissions & intake'
          },
          {
            id: 'seg-2',
            projectId: 'ipermit-auditing',
            billable: true,
            rate: 95,
            startMs: createTimestampForDayOffset(-1, 13, 30, defaultTz),
            endMs: createTimestampForDayOffset(-1, 15, 40, defaultTz),
            note: 'Compliance packet audit'
          },
          {
            id: 'seg-3',
            projectId: 'ipermit-mailing',
            billable: false,
            rate: 0,
            startMs: createTimestampForDayOffset(-1, 15, 40, defaultTz),
            endMs: createTimestampForDayOffset(-1, 17, 10, defaultTz),
            note: 'QA & permit playbook review'
          }
        ]
      },
      {
        id: 'sh-maya-y2',
        employeeId: 'emp-maya',
        approvalStatus: 'Pending',
        clockInMs: createTimestampForDayOffset(-2, 9, 4, defaultTz),
        clockOutMs: createTimestampForDayOffset(-2, 17, 34, defaultTz),
        breaks: [
          {
            id: 'brk-3',
            typeId: 'lunch-30',
            name: 'Lunch Break',
            paid: false,
            startMs: createTimestampForDayOffset(-2, 13, 0, defaultTz),
            endMs: createTimestampForDayOffset(-2, 13, 30, defaultTz)
          }
        ],
        segments: [
          {
            id: 'seg-4',
            projectId: 'ipermit-final-inspection',
            billable: true,
            rate: 95,
            startMs: createTimestampForDayOffset(-2, 9, 4, defaultTz),
            endMs: createTimestampForDayOffset(-2, 16, 0, defaultTz),
            note: 'Final inspection sign-offs'
          },
          {
            id: 'seg-5',
            projectId: 'ipermit-invoice',
            billable: false,
            rate: 0,
            startMs: createTimestampForDayOffset(-2, 16, 0, defaultTz),
            endMs: createTimestampForDayOffset(-2, 17, 34, defaultTz),
            note: 'Admin & documentation update'
          }
        ]
      },
      {
        id: 'sh-maya-y3',
        employeeId: 'emp-maya',
        approvalStatus: 'Approved',
        clockInMs: createTimestampForDayOffset(-3, 9, 18, defaultTz),
        clockOutMs: createTimestampForDayOffset(-3, 17, 20, defaultTz),
        breaks: [
          {
            id: 'brk-4',
            typeId: 'lunch-30',
            name: 'Lunch Break',
            paid: false,
            startMs: createTimestampForDayOffset(-3, 12, 45, defaultTz),
            endMs: createTimestampForDayOffset(-3, 13, 15, defaultTz)
          }
        ],
        segments: [
          {
            id: 'seg-6',
            projectId: 'ipermit-invoice',
            billable: true,
            rate: 85,
            startMs: createTimestampForDayOffset(-3, 9, 18, defaultTz),
            endMs: createTimestampForDayOffset(-3, 17, 20, defaultTz),
            note: 'Batch invoicing & fee reconciliation'
          }
        ]
      },
      {
        id: 'sh-jordan-y1',
        employeeId: 'emp-jordan',
        approvalStatus: 'Approved',
        clockInMs: createTimestampForDayOffset(-1, 9, 2, defaultTz),
        clockOutMs: createTimestampForDayOffset(-1, 18, 2, defaultTz),
        breaks: [
          {
            id: 'brk-j1',
            typeId: 'lunch-60',
            name: 'Lunch Break (1h)',
            paid: false,
            startMs: createTimestampForDayOffset(-1, 13, 0, defaultTz),
            endMs: createTimestampForDayOffset(-1, 14, 0, defaultTz)
          }
        ],
        segments: [
          {
            id: 'seg-j1',
            projectId: 'ipermit-mailing',
            billable: true,
            rate: 80,
            startMs: createTimestampForDayOffset(-1, 9, 2, defaultTz),
            endMs: createTimestampForDayOffset(-1, 17, 0, defaultTz),
            note: 'Certified permit packet mailing'
          },
          {
            id: 'seg-j2',
            projectId: 'ipermit-auditing',
            billable: false,
            rate: 0,
            startMs: createTimestampForDayOffset(-1, 17, 0, defaultTz),
            endMs: createTimestampForDayOffset(-1, 18, 2, defaultTz),
            note: 'Audit SOP review'
          }
        ]
      },
      {
        id: 'sh-jordan-today',
        employeeId: 'emp-jordan',
        approvalStatus: 'Pending',
        clockInMs: Date.now() - 2 * 3600 * 1000 - 15 * 60 * 1000,
        clockOutMs: null,
        breaks: [],
        segments: [
          {
            id: 'seg-jt1',
            projectId: 'ipermit-permit-application',
            billable: true,
            rate: 105,
            startMs: Date.now() - 2 * 3600 * 1000 - 15 * 60 * 1000,
            endMs: null,
            note: 'Active permit intake queue'
          }
        ]
      },
      {
        id: 'sh-priya-y1',
        employeeId: 'emp-priya',
        approvalStatus: 'Pending',
        clockInMs: createTimestampForDayOffset(-1, 8, 50, defaultTz),
        clockOutMs: createTimestampForDayOffset(-1, 16, 40, defaultTz),
        breaks: [
          {
            id: 'brk-p1',
            typeId: 'lunch-30',
            name: 'Lunch Break',
            paid: false,
            startMs: createTimestampForDayOffset(-1, 12, 15, defaultTz),
            endMs: createTimestampForDayOffset(-1, 12, 45, defaultTz)
          }
        ],
        segments: [
          {
            id: 'seg-p1',
            projectId: 'ipermit-auditing',
            billable: true,
            rate: 95,
            startMs: createTimestampForDayOffset(-1, 8, 50, defaultTz),
            endMs: createTimestampForDayOffset(-1, 14, 30, defaultTz),
            note: 'Permit audit queue'
          },
          {
            id: 'seg-p2',
            projectId: 'ipermit-final-inspection',
            billable: false,
            rate: 0,
            startMs: createTimestampForDayOffset(-1, 14, 30, defaultTz),
            endMs: createTimestampForDayOffset(-1, 16, 40, defaultTz),
            note: 'Shift scheduling & QA review'
          }
        ]
      },
      {
        id: 'sh-priya-today',
        employeeId: 'emp-priya',
        approvalStatus: 'Pending',
        clockInMs: Date.now() - 3 * 3600 * 1000,
        clockOutMs: null,
        breaks: [
          {
            id: 'brk-pt1',
            typeId: 'break-10',
            name: 'Break (10m)',
            paid: true,
            startMs: Date.now() - 6 * 60 * 1000,
            endMs: null
          }
        ],
        segments: [
          {
            id: 'seg-pt1',
            projectId: 'ipermit-final-inspection',
            billable: true,
            rate: 95,
            startMs: Date.now() - 3 * 3600 * 1000,
            endMs: null,
            note: 'Live inspection coordination'
          }
        ]
      },
      {
        id: 'sh-marcus-y1',
        employeeId: 'emp-marcus',
        approvalStatus: 'Rejected',
        clockInMs: createTimestampForDayOffset(-1, 9, 14, defaultTz),
        clockOutMs: createTimestampForDayOffset(-1, 16, 14, defaultTz),
        breaks: [
          {
            id: 'brk-m1',
            typeId: 'lunch-30',
            name: 'Lunch Break',
            paid: false,
            startMs: createTimestampForDayOffset(-1, 12, 30, defaultTz),
            endMs: createTimestampForDayOffset(-1, 13, 0, defaultTz)
          }
        ],
        segments: [
          {
            id: 'seg-m1',
            projectId: 'ipermit-invoice',
            billable: true,
            rate: 85,
            startMs: createTimestampForDayOffset(-1, 9, 14, defaultTz),
            endMs: createTimestampForDayOffset(-1, 16, 14, defaultTz),
            note: 'Enterprise client invoicing (missing break verification)'
          }
        ]
      }
    ];

    var ptoRequests = [
      {
        id: 'pto-1',
        employeeId: 'emp-marcus',
        type: 'vacation',
        startDate: dateKeyOffset(0, defaultTz),
        endDate: dateKeyOffset(0, defaultTz),
        hours: 8,
        status: 'Approved',
        reason: 'Long weekend family trip',
        createdAt: Date.now() - 5 * 86400000
      },
      {
        id: 'pto-2',
        employeeId: 'emp-maya',
        type: 'vacation',
        startDate: dateKeyOffset(6, defaultTz),
        endDate: dateKeyOffset(7, defaultTz),
        hours: 16,
        status: 'Approved',
        reason: 'Annual winter break',
        createdAt: Date.now() - 4 * 86400000
      },
      {
        id: 'pto-3',
        employeeId: 'emp-jordan',
        type: 'sick',
        startDate: dateKeyOffset(3, defaultTz),
        endDate: dateKeyOffset(3, defaultTz),
        hours: 4,
        status: 'Pending',
        reason: 'Morning medical appointment (half day)',
        createdAt: Date.now() - 1 * 86400000
      },
      {
        id: 'pto-4',
        employeeId: 'emp-maya',
        type: 'sick',
        startDate: dateKeyOffset(-7, defaultTz),
        endDate: dateKeyOffset(-7, defaultTz),
        hours: 8,
        status: 'Approved',
        reason: 'Migraine recovery day',
        createdAt: Date.now() - 8 * 86400000
      }
    ];

    var schedules = [
      { id: 'sch-1', employeeId: 'emp-maya', dateKey: dateKeyOffset(0, defaultTz), start: '09:00', end: '18:00', timezone: 'Asia/Manila', workflow: 'iPermit · Permit Application', kind: 'Shift' },
      { id: 'sch-2', employeeId: 'emp-maya', dateKey: dateKeyOffset(1, defaultTz), start: '09:00', end: '18:00', timezone: 'Asia/Manila', workflow: 'iPermit · Auditing', kind: 'Shift' },
      { id: 'sch-3', employeeId: 'emp-maya', dateKey: dateKeyOffset(2, defaultTz), start: '10:00', end: '11:00', timezone: 'Asia/Manila', workflow: 'Annual HIPAA Compliance Sync', kind: 'Meeting' },
      { id: 'sch-4', employeeId: 'emp-maya', dateKey: dateKeyOffset(4, defaultTz), start: '09:00', end: '18:00', timezone: 'Asia/Manila', workflow: 'iPermit · Final Inspection', kind: 'Shift' },
      { id: 'sch-5', employeeId: 'emp-jordan', dateKey: dateKeyOffset(0, defaultTz), start: '09:00', end: '18:00', timezone: 'America/Chicago', workflow: 'iPermit · Permit Application', kind: 'Shift' },
      { id: 'sch-6', employeeId: 'emp-priya', dateKey: dateKeyOffset(0, defaultTz), start: '09:00', end: '18:00', timezone: 'Asia/Manila', workflow: 'iPermit · Final Inspection', kind: 'Shift' },
      { id: 'sch-7', employeeId: 'emp-maya', dateKey: dateKeyOffset(5, defaultTz), start: '00:00', end: '23:59', timezone: 'Asia/Manila', workflow: 'Company Holiday — Observance', kind: 'Holiday' }
    ];

    var announcements = [
      {
        id: 'ann-rel-qa-v4',
        pinned: true,
        category: 'ERP Releases',
        title: 'QA Preview v4 — Dual-Signature E-Sign Contracts, Google Docs Bridge & Slack Sync',
        body: 'Currently live in QA for testing:\n• Recruitment Requisitions now support Skillset (Non-Voice, Voice, Hybrid) & Assigned Workflow, plus automated Google Doc creation & Gmail dispatch (CC: daryl@solaristaffing.com, jp@solaristaffing.com).\n• Built-in Tokenized E-Sign Portal (?sign=) with drawn signatures and Dual-Signature enforcement (Contractor + CEO Counter-Signature required before Hired status).\n• Upgraded Team Chat with Floating/Pop-Out window, unread badges, @mention alert banner, Slack API importer, Slack-to-ERP employee sync, and channel member management.\n• Added FI02 Final Inspection training simulator and WFM 8h cap / zero-OT / break billability rules.',
        author: 'Solari ERP Team · QA Release Notes',
        dateKey: dateKeyOffset(0, defaultTz)
      },
      {
        id: 'ann-rel-day3',
        pinned: false,
        category: 'ERP Releases',
        title: 'Release v3 — Executive Branding, Interactive Schedules, Formal Contracts & CEO Invoice Sign-Off',
        body: 'Highlights from our latest Production release:\n• SOLARI STAFFING ERP branding with Topbar Role Impersonation (Admin/CEO preview) and Supervisor Live Status controls.\n• Interactive Weekly Schedules supporting drag-and-drop, copy/paste, and US Holiday scheduling.\n• Formal Independent Contractor Agreement PDF generator with customizable workflow scope.\n• Client Profile FTE & Work Order links plus 40-hour cap and Executive Invoice Sign-Off workflow.',
        author: 'Solari ERP Team · Release Notes',
        dateKey: dateKeyOffset(0, defaultTz)
      },
      {
        id: 'ann-rel-day2',
        pinned: false,
        category: 'ERP Releases',
        title: 'Release v2 — Workspace, Team Chat, Approval Center, Running Payroll & ATS Hiring',
        body: 'Major operations & HRIS additions:\n• Launched Agent Workspace, Team Chat, Mon–Fri Weekly Schedules with popup drill-down, and color-coded calendar/swap tracking.\n• Added Approval Center (Timesheet Cadence, Timeclock Modifications, Payroll Disputes, PTO & Billable Sign-Offs) and 5th/20th Running Payroll cutoffs.\n• Enforced strictly non-billable Admin Tasks, >9h idle auto clock-out, automatic Clerk invite emails, HR Role Permissions editing, and ATS Offer → Exam → Hired onboarding flow.',
        author: 'Solari ERP Team · Release Notes',
        dateKey: dateKeyOffset(-1, defaultTz)
      },
      {
        id: 'ann-rel-day1',
        pinned: false,
        category: 'ERP Releases',
        title: 'Day 1 Launch — Core Solari Staffing ERP, Clerk Auth & Cloud Sync',
        body: 'Foundation deployed on erp.solaristaffing.net:\n• Secure Clerk sign-in with Cloudflare KV real-time cloud sync across all users.\n• Multi-timezone Home clocks, Timeclock (Clock In/Out, Paid/Unpaid Breaks, Workflow switching), and post-login Active Context prompt.\n• 9-tier Role-Based Access Control (Agent through CEO/Admin), Employee Onboarding, Client Profiles with billable FTE estimates, and Salary + PTO/SL accrual tracking (56h PTO / 40h SL caps).',
        author: 'Solari ERP Team · Release Notes',
        dateKey: dateKeyOffset(-2, defaultTz)
      },
      {
        id: 'ann-1',
        pinned: false,
        category: 'Memos',
        title: 'Annual HIPAA & Data Privacy Recertification',
        body: 'All Iloilo and Manila-Remote delivery agents must complete the 2026 data privacy & compliance refresher by Dec 15.',
        author: 'Samira Patel · People Operations',
        dateKey: dateKeyOffset(-1, defaultTz)
      },
      {
        id: 'ann-2',
        pinned: false,
        category: 'Memos',
        title: 'Holiday Shift Differentials & Timecard Approval Cadence',
        body: 'Daily-cadence timecards must be clocked out with verified unpaid meal breaks before 6:00 PM PHT for next-morning digest alerts.',
        author: 'Jordan Alvarez · Workforce Ops',
        dateKey: dateKeyOffset(-2, defaultTz)
      },
      {
        id: 'ann-3',
        pinned: false,
        category: 'General Announcement',
        title: 'iPermit Portal v4.2 Queue Routing Update',
        body: 'Permit Application and Final Inspection tickets now share unified SLA tags. Use the Client Tools launcher on Home to access the updated portal.',
        author: 'Priya Nair · QA Supervisor',
        dateKey: dateKeyOffset(-4, defaultTz)
      }
    ];

    var clientTools = JSON.parse(JSON.stringify(DEFAULT_CLIENT_TOOLS));

    var compensationRequests = [
      { id: 'comp-1', employeeId: 'emp-maya', currentRate: 95, requestedRate: 105, effectiveDate: dateKeyOffset(14, defaultTz), reason: 'Annual merit review & Tier-2 iPermit audit certification', status: 'Pending' },
      { id: 'comp-2', employeeId: 'emp-priya', currentRate: 90, requestedRate: 98, effectiveDate: dateKeyOffset(-10, defaultTz), reason: 'Promotion to QA & Operations Supervisor', status: 'Approved' }
    ];

    var auditTrail = [
      { id: 'aud-1', employeeId: 'emp-maya', action: 'Role Profile Assigned', detail: 'Assigned Data Entry Specialist (Delivery)', actor: 'Samira Patel', at: Date.now() - 12 * 86400000 },
      { id: 'aud-2', employeeId: 'emp-maya', action: 'Approval Cadence Override', detail: 'Timecard approval cadence set to Daily', actor: 'Jordan Alvarez', at: Date.now() - 6 * 86400000 },
      { id: 'aud-3', employeeId: 'emp-maya', action: 'Certification Verified', detail: 'HIPAA Annual Compliance (Valid 2026)', actor: 'Priya Nair', at: Date.now() - 2 * 86400000 }
    ];

    var requisitions = [
      { id: 'req-1', title: 'Final Inspection Specialist (Iloilo)', department: 'Delivery', client: 'iPermit', location: 'Iloilo, PH', openings: 5, status: 'Open', hiringManager: 'Jordan Alvarez' },
      { id: 'req-2', title: 'Permit Application Analyst', department: 'Delivery', client: 'iPermit', location: 'Manila - Remote', openings: 3, status: 'Open', hiringManager: 'Priya Nair' },
      { id: 'req-3', title: 'QA Calibration Specialist', department: 'Compliance', client: 'iPermit', location: 'Iloilo, PH', openings: 1, status: 'Interviewing', hiringManager: 'Samira Patel' }
    ];

    var candidates = [
      { id: 'cand-1', reqId: 'req-1', name: 'Camille Santos', email: 'camille.santos@mail.com', stage: 'Interview', interviewStatus: 'Technical Screen Scheduled', score: '92%', appliedDate: dateKeyOffset(-5, defaultTz) },
      { id: 'cand-2', reqId: 'req-1', name: 'Rafael Mendoza', email: 'rafael.m@mail.com', stage: 'Offer', interviewStatus: 'Final Offer Sent', score: '95%', appliedDate: dateKeyOffset(-9, defaultTz) },
      { id: 'cand-3', reqId: 'req-2', name: 'Kofi Mensah', email: 'kofi.mensah@mail.com', stage: 'Screening', interviewStatus: 'HR Screen Completed', score: '88%', appliedDate: dateKeyOffset(-3, defaultTz) },
      { id: 'cand-4', reqId: 'req-2', name: 'Denise Villanueva', email: 'denise.v@mail.com', stage: 'Applied', interviewStatus: 'Resume Under Review', score: '—', appliedDate: dateKeyOffset(-1, defaultTz) },
      { id: 'cand-5', reqId: 'req-3', name: 'Liam Bautista', email: 'liam.b@mail.com', stage: 'Hired', interviewStatus: 'Onboarding Starting Mon', score: '97%', appliedDate: dateKeyOffset(-14, defaultTz) }
    ];

    var crmStages = ['Lead In', 'Contact Made', 'Proposal Sent', 'Negotiation', 'Won', 'Lost'];
    var crmDeals = [
      { id: 'deal-1', title: 'iPermit WO #13 — Final Inspection Expansion', client: 'iPermit', value: 24500, stage: 'Negotiation', closeDate: dateKeyOffset(12, defaultTz), owner: 'Mike Dershowitz', activity: 'Today · Redline call' },
      { id: 'deal-2', title: 'iPermit — Municipal Batch Auditing Pod', client: 'iPermit', value: 38000, stage: 'Proposal Sent', closeDate: dateKeyOffset(18, defaultTz), owner: 'Jordan Alvarez', activity: 'Due tomorrow · Pricing follow-up' },
      { id: 'deal-3', title: 'Apex Logistics — Back-Office Invoice Pod', client: 'Apex Logistics', value: 19200, stage: 'Contact Made', closeDate: dateKeyOffset(25, defaultTz), owner: 'Mike Dershowitz', activity: 'Scheduled · Discovery demo' },
      { id: 'deal-4', title: 'Northstar Health — Claims QA Team (6 FTE)', client: 'Northstar Health', value: 52000, stage: 'Lead In', closeDate: dateKeyOffset(35, defaultTz), owner: 'Samira Patel', activity: 'New inbound inquiry' },
      { id: 'deal-5', title: 'iPermit WO #12 — Dedicated Permitting Renewal', client: 'iPermit', value: 87365, stage: 'Won', closeDate: dateKeyOffset(-3, defaultTz), owner: 'Mike Dershowitz', activity: 'Executed & Live' }
    ];

    var workorders = [];

    return {
      version: 3,
      activeEmployeeId: 'emp-maya',
      selectedTimezone: defaultTz,
      workspaceRole: 'employee',
      rolePreview: null,
      theme: 'light',
      sidebarCollapsed: false,
      usdToPhpRate: 58.50,
      autoNotifyOnOpen: true,
      digestScheduleTime: '08:30',
      employees: employees,
      shifts: shifts,
      ptoRequests: ptoRequests,
      schedules: schedules,
      scheduleSwaps: [],
      announcements: announcements,
      clientTools: clientTools,
      compensationRequests: compensationRequests,
      auditTrail: auditTrail,
      requisitions: requisitions,
      candidates: candidates,
      contracts: [],
      workspaceLogs: [],
      simAttempts: [],
      chatChannels: [
        { id: 'ch-general', slug: 'general', name: 'general', description: 'Company-wide announcements and shift handoffs', topic: 'Company-Wide', isPrivate: false, source: 'solari', createdAt: Date.now() - 86400000 },
        { id: 'ch-leadership', slug: 'leadership', name: 'leadership', description: 'Supervisors, Managers, HR, and Leadership coordination', topic: 'Supervisors & Managers+', isPrivate: true, leadOnly: true, source: 'solari', createdAt: Date.now() - 86400000 }
      ],
      chatMessages: [
        { id: 'msg-welcome', channel: 'general', fromId: 'emp-maya', fromName: 'Abigail Rodrigo', fromInitials: 'AR', toId: '', text: 'Welcome to Solari Internal Team Chat! Use this channel for shift handoffs and floor support.', at: Date.now() - 3600000, reactions: [{ emoji: '👋', count: 1, userIds: ['emp-maya'] }], isPinned: true, source: 'solari' }
      ],
      chatLastRead: {},
      slackImportHistory: [],
      crmStages: crmStages,
      crmDeals: crmDeals,
      workorders: workorders,
      customWorkflows: [],
      customClients: [],
      rolePermissionOverrides: {},
      deletedShiftIds: [],
      deletedScheduleIds: [],
      deletedAnnouncementIds: [],
      timeclockModifications: [],
      payrollDisputes: [],
      notifications: [],
      monthlyBillableApprovals: {},
      excessHourApprovals: {},
      integrations: {},
      dismissedBannerKeys: {}
    };
  }

  var DEFAULT_CLIENT_TOOLS = [
    // iPermit · Final Inspection (FI02 SOP v1.3)
    {
      id: 'ct-fi-ipermit-pro',
      name: 'iPermit Pro Portal',
      client: 'iPermit',
      workflowId: 'ipermit-final-inspection',
      workflow: 'Final Inspection',
      sopStep: 'SOP Steps 1–3, 11–12',
      tag: 'Primary Portal',
      url: 'https://ipermitpro.com',
      desc: 'Primary permit management, status boxes & inspection scheduling',
      requiresUsIp: true
    },
    {
      id: 'ct-fi-airtable',
      name: 'Airtable Codebook',
      client: 'iPermit',
      workflowId: 'ipermit-final-inspection',
      workflow: 'Final Inspection',
      sopStep: 'SOP Step 4',
      tag: 'Guides',
      url: 'https://airtable.com',
      desc: 'City/county scheduling guides, ladder & contractor rules'
    },
    {
      id: 'ct-fi-jotform',
      name: 'Jotform Intake Forms',
      client: 'iPermit',
      workflowId: 'ipermit-final-inspection',
      workflow: 'Final Inspection',
      sopStep: 'SOP Step 1',
      tag: 'Forms',
      url: 'https://www.jotform.com',
      desc: 'Digital forms: verify homeowner name, phone & project details'
    },
    {
      id: 'ct-fi-zoho',
      name: 'Zoho CRM · Job Records',
      client: 'iPermit',
      workflowId: 'ipermit-final-inspection',
      workflow: 'Final Inspection',
      sopStep: 'Job Lookup',
      tag: 'CRM',
      url: 'https://one.zoho.com/zohoone/ipermit/home/cxapp/crm-194813000000002071/org746745924',
      desc: 'Job records, permit lookups & historical installation photos'
    },
    {
      id: 'ct-fi-o365',
      name: 'Office 365 / Outlook',
      client: 'iPermit',
      workflowId: 'ipermit-final-inspection',
      workflow: 'Final Inspection',
      sopStep: 'SOP Sec 3 & 8',
      tag: 'Email / M365',
      url: 'https://www.office.com',
      desc: 'Arcxis OneLogin Outlook, Teams, Excel & city scheduling emails'
    },
    {
      id: 'ct-fi-ringcentral',
      name: 'RingCentral (855-742-8171)',
      client: 'iPermit',
      workflowId: 'ipermit-final-inspection',
      workflow: 'Final Inspection',
      sopStep: 'SOP Sec 8',
      tag: 'Voice',
      url: 'https://app.ringcentral.com',
      desc: 'Business calls & direct FI line; call logs serve as proof'
    },
    {
      id: 'ct-fi-textline',
      name: 'Textline SMS',
      client: 'iPermit',
      workflowId: 'ipermit-final-inspection',
      workflow: 'Final Inspection',
      sopStep: 'SOP Step 13',
      tag: 'SMS',
      url: 'https://application.textline.com',
      desc: 'Homeowner & contractor SMS confirmations with non-guarantee disclaimer'
    },
    {
      id: 'ct-fi-jibble',
      name: 'Jibble Time Tracking',
      client: 'iPermit',
      workflowId: 'ipermit-final-inspection',
      workflow: 'Final Inspection',
      sopStep: 'SOP Sec 3',
      tag: 'Time Tracking',
      url: 'https://web.jibble.io',
      desc: 'Client shift time tracking (desktop app captures screenshots every 5m)'
    },

    // iPermit · Invoice (Invoicing SOP)
    {
      id: 'ct-inv-zoho-queue',
      name: 'Zoho CRM · Invoices Queue',
      client: 'iPermit',
      workflowId: 'ipermit-invoice',
      workflow: 'Invoice',
      sopStep: 'SOP Step 1',
      tag: 'Queue',
      url: 'https://one.zoho.com/zohoone/ipermit/home/cxapp/crm-194813000000002071/org746745924/tab/Invoices/custom-view/4846992000010511331/list?filter_id=4846992001486834816&page=1',
      desc: 'Jen\'s saved filter (No QB Invoice #) — click Job ID or batch same company'
    },
    {
      id: 'ct-inv-zoho-price',
      name: 'Zoho CRM · Company Price List',
      client: 'iPermit',
      workflowId: 'ipermit-invoice',
      workflow: 'Invoice',
      sopStep: 'SOP Step 2',
      tag: 'Pricing',
      url: 'https://one.zoho.com/zohoone/ipermit/home/cxapp/crm-194813000000002071/org746745924/tab/CustomModule1/4846992001250500517?redirect=false',
      desc: 'Switch to Standard View -> scroll to Company Price List to verify Service Fee'
    },
    {
      id: 'ct-inv-qbo-cust',
      name: 'QuickBooks Online · Customer Detail',
      client: 'iPermit',
      workflowId: 'ipermit-invoice',
      workflow: 'Invoice',
      sopStep: 'SOP Step 5',
      tag: 'Emails',
      url: 'https://qbo.intuit.com/app/customerdetail?nameId=1820',
      desc: 'Verify whether company has multiple billing emails and add all to invoice'
    },
    {
      id: 'ct-inv-qbo-home',
      name: 'QuickBooks Online · Home / Invoices',
      client: 'iPermit',
      workflowId: 'ipermit-invoice',
      workflow: 'Invoice',
      sopStep: 'SOP Steps 4–6',
      tag: 'Billing',
      url: 'https://qbo.intuit.com/app/homepage',
      desc: 'Search Job ID, place Permit & Processing fees ABOVE Service Fees, Save & Close'
    },

    // iPermit · Permit Application (Playbook)
    {
      id: 'ct-pa-ipermit-pro',
      name: 'iPermit Pro Portal',
      client: 'iPermit',
      workflowId: 'ipermit-permit-application',
      workflow: 'Permit Application',
      sopStep: 'SOP Steps 1–4',
      tag: 'Primary Portal',
      url: 'https://ipermitpro.com',
      desc: 'Validate applicant entity/license, submit intake packet & log jurisdiction tracking #',
      requiresUsIp: true
    },
    {
      id: 'ct-pa-zoho',
      name: 'Zoho CRM · Job Packets',
      client: 'iPermit',
      workflowId: 'ipermit-permit-application',
      workflow: 'Permit Application',
      sopStep: 'SOP Steps 1 & 3',
      tag: 'CRM',
      url: 'https://one.zoho.com/zohoone/ipermit/home/cxapp/crm-194813000000002071/org746745924',
      desc: 'Retrieve engineered drawings, COI, authorization letters & site scope'
    },
    {
      id: 'ct-pa-airtable',
      name: 'Airtable Codebook',
      client: 'iPermit',
      workflowId: 'ipermit-permit-application',
      workflow: 'Permit Application',
      sopStep: 'SOP Step 2',
      tag: 'Jurisdictions',
      url: 'https://airtable.com',
      desc: 'Municipal jurisdiction intake forms, fee schedules & portal requirements'
    },
    {
      id: 'ct-pa-o365',
      name: 'Office 365 / Outlook',
      client: 'iPermit',
      workflowId: 'ipermit-permit-application',
      workflow: 'Permit Application',
      sopStep: 'Coordination',
      tag: 'Email / M365',
      url: 'https://www.office.com',
      desc: 'Permit intake correspondence & jurisdiction follow-ups (permits@ipermitusa.com)'
    },

    // iPermit · Auditing (Playbook)
    {
      id: 'ct-aud-ipermit-pro',
      name: 'iPermit Pro Portal',
      client: 'iPermit',
      workflowId: 'ipermit-auditing',
      workflow: 'Auditing',
      sopStep: 'SOP Steps 1–4',
      tag: 'Audit Queue',
      url: 'https://ipermitpro.com',
      desc: 'Audit parcel, owner, contractor fields, required stamps & attachment legibility',
      requiresUsIp: true
    },
    {
      id: 'ct-aud-zoho',
      name: 'Zoho CRM · Compliance Records',
      client: 'iPermit',
      workflowId: 'ipermit-auditing',
      workflow: 'Auditing',
      sopStep: 'SOP Steps 2–4',
      tag: 'CRM',
      url: 'https://one.zoho.com/zohoone/ipermit/home/cxapp/crm-194813000000002071/org746745924',
      desc: 'Inspect compliance defects and record Audit Pass or Exception Hold disposition'
    },
    {
      id: 'ct-aud-airtable',
      name: 'Airtable Codebook',
      client: 'iPermit',
      workflowId: 'ipermit-auditing',
      workflow: 'Auditing',
      sopStep: 'SOP Step 1',
      tag: 'Compliance',
      url: 'https://airtable.com',
      desc: 'Local municipal code rules, expirations & required contractor license checks'
    },

    // iPermit · Mailing (Playbook + FI02 Sec 7.3)
    {
      id: 'ct-mail-ipermit-pro',
      name: 'iPermit Pro Portal',
      client: 'iPermit',
      workflowId: 'ipermit-mailing',
      workflow: 'Mailing',
      sopStep: 'SOP Steps 1–4',
      tag: 'Mailing Queue',
      url: 'https://ipermitpro.com',
      desc: 'Verify OG/OTC mailing destination, attach carrier tracking # & confirm dispatch',
      requiresUsIp: true
    },
    {
      id: 'ct-mail-zoho',
      name: 'Zoho CRM · Dispatch Records',
      client: 'iPermit',
      workflowId: 'ipermit-mailing',
      workflow: 'Mailing',
      sopStep: 'SOP Steps 1–2',
      tag: 'CRM',
      url: 'https://one.zoho.com/zohoone/ipermit/home/cxapp/crm-194813000000002071/org746745924',
      desc: 'Municipality street/PO Box destination, recipient desk & fee check enclosure details'
    },
    {
      id: 'ct-mail-o365',
      name: 'Office 365 / Outlook',
      client: 'iPermit',
      workflowId: 'ipermit-mailing',
      workflow: 'Mailing',
      sopStep: 'Coordination',
      tag: 'Dispatch',
      url: 'https://www.office.com',
      desc: 'Coordinate certified OG/OTC permit dispatches (mailing@ipermitusa.com)'
    },

    // Solari · Shared / Internal
    {
      id: 'ct-sol-us-browser',
      name: 'Dedicated US Browser (Final Inspection)',
      client: 'Solari',
      workflowId: 'solari-shared',
      workflow: 'Shared / Internal',
      sopStep: 'Per-Agent Seat',
      tag: 'US Remote Chrome',
      url: 'https://us-browser.solaristaffing.net',
      desc: 'Your isolated US-IP Chrome desktop for US-only city & county permit portals',
      dynamicUsBrowser: true
    },
    {
      id: 'ct-sol-rocketchat',
      name: 'Solari Team Chat (Rocket.Chat)',
      client: 'Solari',
      workflowId: 'solari-shared',
      workflow: 'Shared / Internal',
      sopStep: 'Communication',
      tag: 'Team Chat',
      url: 'https://chat.solaristaffing.net',
      desc: 'Real-time channels, team lead support & direct messages'
    },
    {
      id: 'ct-sol-gdocs',
      name: 'Google Workspace / Docs',
      client: 'Solari',
      workflowId: 'solari-shared',
      workflow: 'Shared / Internal',
      sopStep: 'Documentation',
      tag: 'Playbooks',
      url: 'https://docs.google.com',
      desc: 'Shared SOP playbooks, cheat sheets & operations trackers'
    }
  ];

  var ERP_RELEASE_CATALOG = [
    {
      id: 'ann-rel-day1',
      releaseId: 'rel-v1-day1',
      dateKey: '2026-12-01',
      pinned: false,
      category: 'ERP Releases',
      title: 'Day 1 Launch — Core Solari Staffing ERP, Clerk Auth & Cloud Sync',
      body: 'Foundation deployed:\n• Secure Clerk sign-in with Cloudflare KV real-time cloud sync across all users.\n• Multi-timezone Home clocks, Timeclock (Clock In/Out, Paid/Unpaid Breaks, Workflow switching), and post-login Active Context prompt.\n• 9-tier Role-Based Access Control (Agent through Executive/CEO), Employee Onboarding, Client Profiles with billable FTE estimates, and Salary + PTO/SL accrual tracking.',
      author: 'Solari ERP Team · Release Notes'
    },
    {
      id: 'ann-rel-day2',
      releaseId: 'rel-v2-core',
      dateKey: '2026-12-02',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v2 — Workspace, Team Chat, Approval Center & Running Payroll',
      body: 'Operations & HRIS additions:\n• Agent Workspace, Team Chat, Mon–Fri Weekly Schedules with popup drill-down, and swap tracking.\n• Approval Center (Timesheet Cadence, Timeclock Modifications, Payroll Disputes, PTO & Billable Sign-Offs) and 5th/20th Running Payroll cutoffs.\n• Non-billable internal Admin Tasks, auto clock-out watchdog, Clerk auto-provisioning, and ATS Offer → Exam → Hired flow.',
      author: 'Solari ERP Team · Release Notes'
    },
    {
      id: 'ann-rel-day3',
      releaseId: 'rel-v3-workflows',
      dateKey: '2026-12-03',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v3 — Interactive Schedules, Client Profiles, FI02 Simulator & Monthly Review',
      body: 'Workflow & Billing upgrades:\n• Interactive Weekly/Monthly Schedules with drag-and-drop, Copy/Paste (ESC to clear), and US Holidays.\n• Final Inspection (FI02) Simulation with Suggested Script & AI Coach Bot.\n• Billables per-workflow Review Hours with Manager Override, Coverage Date Range on Invoice PDFs, Timesheet Billable/Non-Billable tabs, and multi-workflow Work Orders.',
      author: 'Solari ERP Team · Release Notes'
    },
    {
      id: 'ann-rel-day4',
      releaseId: 'rel-v4-chat-wfm',
      dateKey: '2026-12-05',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v4 — Solari Chat Mobile App (/chat), Floating Mentions, Schedule Auto Clock-Out & Holiday Block',
      body: 'Previous ERP improvements:\n• Installable Solari Chat PWA at /chat (Android, iPhone & Desktop) with strict Private Channels, live @mention floats across all views, ON/OFF notification switch, auto-scroll, and instant sync.\n• Live Work Status dropdown visibility & topbar Break Timer; standardized Breaks to 10m Break (Paid), 1h Lunch (Unpaid), and 5m Bio Break (Paid).',
      author: 'Solari ERP Team · Release Notes'
    },
    {
      id: 'ann-rel-v5',
      releaseId: 'rel-v5-rc-sentinel-ats',
      dateKey: '2026-12-08',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v5 — Live Rocket.Chat Pop-Up & Video Calls, Sentinel Bot Alerts, Real-Time Releases & ATS Auto-Onboarding',
      body: 'Live now across Solari Staffing ERP:\n• Real-time Rocket.Chat Floating Pop-Up & Unread Counter across every ERP screen, plus 1-click Video Conferencing inside Team Chat.\n• Auto clock-out permanently removed & Timeclock Live Status protected with Sentinel Bot real-time Admin alerts (unexpected sign-out or status change).\n• Recruitment Hub redesigned with uncrowded phase cards & filters, plus automatic Employee Directory + Clerk user creation when an applicant is marked Hired.\n• ERP Releases announcement board now auto-publishes in real time whenever a new release goes live.',
      author: 'Solari ERP Team · Release Notes'
    },
    {
      id: 'ann-rel-v6',
      releaseId: 'rel-v6-ops-wfm-ats-rc',
      dateKey: '2026-12-08',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v6 — Invoicing SOP & EOD Running Weekly Link, Paid FI Lunch, WFM/Approval Filters, ATS Statuses & 40h/Wk Cap',
      body: 'What is new in Solari Staffing ERP:\n• Operations Hub > Invoices: Updated Zoho/QB SOP, real-time locked Date Tracker, and Invoice # input beside Job ID.\n• Client Reporting EOD: Invoiced, On Hold, Flagged, and AHT summary + Attendance gap + Running Weekly Summary + live "See Total" daily itemized browser link.\n• Timeclock & Billables: Added 1h Billable Lunch; Final Inspection Training lunches auto-paid; weekly 40h per-employee cap (not monthly).\n• WFM & Approvals: Per Workflow + Custom Date Picker in Timesheets; Per User/Workflow filters in Billables; Agents can view Filed Time-Off status.\n• Recruitment & Team Chat: Added Rejected/No Show/Accepted/Reprofiled statuses; Hired allowed without CEO signature; steady full-screen Rocket.Chat & RC-styled notification floats.',
      author: 'Solari ERP Team · Release Notes'
    },
    {
      id: 'ann-rel-v7',
      releaseId: 'rel-v7-eod-rc-favicon',
      dateKey: '2026-12-08',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v7 — Expanded EOD Details + Per-Day See Total, Topbar Billable Lunch, Optional Exam, Docked Rocket.Chat & New Favicon',
      body: 'Refinements live in Solari Staffing ERP:\n• Executive Client EOD Modal: Wide preview + Expand Details toggle; Running Weekly Summary now shows every weekday with a per-day "See Total Itemized ↗" button.\n• Topbar Status Menu: Added Lunch Break (1 hr · Billable) option directly in the header dropdown.\n• Recruitment Hub: Interview Exam attachment is now optional before moving applicants to Hired.\n• Team Chat & Branding: Fixed docked Rocket.Chat full-screen visibility inside the page, suppressed legacy Slack chat floats, enlarged the Home sidebar logo, and updated the Solari browser favicon.',
      author: 'Solari ERP Team · Release Notes'
    },
    {
      id: 'ann-rel-v8',
      releaseId: 'rel-v8-eod-monfri-stipend-rc',
      dateKey: '2026-12-08',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v8 — Mon–Fri EOD Running Weekly & Daily Itemized Fixes, Hired Internet Stipend & Clickable Signed Contract, Rocket.Chat Spacing & New Logo',
      body: 'Latest improvements now live:\n• Client Reporting EOD: "Week of" running summary runs Monday through Friday; replaced "All Days ↗" with "See Total Daily Itemized Invoices ↗"; fixed timezone and date matching so per-day "See Total Itemized ↗" displays all daily invoiced/on-hold/flagged records accurately.\n• Employee Directory & Onboarding: Fixed hired employees missing monthly Internet Stipend in Compensation (now editable alongside Monthly Salary) and made Signed Independent Contractor Agreement attachments clickable to open the full executed contract.\n• Team Chat (Rocket.Chat): Added message block & reaction spacing CSS so chat lines and emoji reactions never overlap.\n• Branding: Updated the Solari Staffing ERP sidebar and login logo.',
      author: 'Solari ERP Team · Release Notes'
    },
    {
      id: 'ann-rel-v9',
      releaseId: 'rel-v9-sync500-apply-wo-layout',
      dateKey: '2026-12-08',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v9 — Timeclock Sync 500 Fix, Centered Sidebar Logo, Drill-Down Scroll Layout, Auto Requisition Openings + Public Apply Portal, & Workflow-Based Work Orders',
      body: 'What is new in Release v9:\n• Timeclock & Sync Reliability: Fixed the HTTP 500 server error on PUT /api/state (scoped Sentinel webhook dispatch) so Live Status and Timeclock updates save cleanly without console errors.\n• Interactive Schedule & Timeclock Drill-Down: Stacked the Schedules and Timeclocks tables full-width with pinned headers and table-level scrollbars so scrolling never requires reaching the bottom of the popup.\n• Recruitment Hub & Public Apply Portal: Requisition open counts now auto-update when candidates are marked Hired (marking Filled once openings reach 0), plus each requisition includes a shareable /apply?req=... application link with standard applicant fields and a required Resume upload.\n• Client Management & Branding: Added "Generate WO" directly on Workflow Profiles (plus Workflow Profile autofill in the Work Order modal) and centered the Home sidebar logo.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 8, 9, 0, 0)
    },
    {
      id: 'ann-rel-v10',
      releaseId: 'rel-v10-fi02-v13-simulator',
      dateKey: '2026-12-08',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v10 — Polished FI02 v1.3 SOP & FI Scheduler Trainer Simulator',
      body: 'Upgraded FI02 Final Inspections Simulation:\n• Complete Polished FI02 v1.3 SOP reference, B10 interactive workflow stepper, and Section 3 Onboarding Checklist + Troubleshooting Quiz.\n• 10 strictly fictional starter scenarios (Clean Plumbing, HERS Hold, Riverside Self-Cert, Mobile Home HCD $230 rule, Lost OG Duplicate, iPermit Ladder Gate, Palm Desert Virtual, Torrance IVR Code 390 Keypad, Irate Voicemail >=24h, Expired CA vs Out-of-State).\n• Deterministic 27-rule engine (R01–R27) with critical rule flags, Guided vs Exam modes, Mock Airtable Codebook, Bottom-Up Close-Out validator, and Trainer CSV scorecard export.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 8, 11, 0, 0)
    },
    {
      id: 'ann-rel-v11',
      releaseId: 'rel-v11-fi-us-browser',
      dateKey: '2026-12-08',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v11 — Embedded US Remote Browser (Kasm US Chrome) & Live US IP Status in Final Inspection Workspace',
      body: 'Final Inspection US Browser & Geo Integration:\n• Operations Hub -> Final Inspection now includes an Embedded US Remote Browser tab/pane (for free Mainland US Kasm Workspaces Chrome sessions) synced across all team members.\n• Added live Cloudflare edge IP/country verification (/api/network/geo) showing US IP Active vs Non-US IP directly in the Final Inspection workspace toolbar.\n• Added dedicated Final Inspection portals (iPermit Pro, Airtable Codebook, Zoho CRM, RingCentral) and Admin US Browser settings modal.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 8, 13, 0, 0)
    },
    {
      id: 'ann-rel-v12',
      releaseId: 'rel-v12-isolated-us-seats',
      dateKey: '2026-12-09',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v12 — Isolated Per-Agent US Chrome Seats & Clean California Exit IP',
      body: 'US Browser Seat Isolation & Portal Reliability:\n• Upgraded the US Browser backend into 6 completely isolated Chromium containers (us1–us5 dedicated to each Final Inspection scheduler plus an Admin/Overflow seat) so sessions no longer mirror across agents.\n• Pinned Gluetun to a California US WireGuard exit node so US-only municipal portals (such as eTRAKiT) open cleanly without HTTP 403 blocks.\n• Updated Solari ERP workspace routing to automatically assign and open each logged-in agent\'s dedicated seat.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 9, 0, 30, 0)
    },
    {
      id: 'ann-rel-v13',
      releaseId: 'rel-v13-ats-modal-home-filter-rc-names',
      dateKey: '2026-12-09',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v13 — One-Window Recruitment Pipeline & Applicant Details Modal, Home Active-Only Presence Filter & Rocket.Chat Full Names',
      body: 'Workspace Usability & Team Visibility:\n• Recruitment Hub: Arranged all 5 Candidate Pipeline Stages side-by-side to fit cleanly in one window, with a clickable "Details ↗" link on each card opening the full Applicant Details pop-up modal.\n• Home Dashboard: Added Online & Active / Offline / All presence filters under All Employee Logins & Live Activities and hid Terminated, Suspended, Revoked, Inactive, Resigned, and Offboarded employees.\n• Team Chat (Rocket.Chat): Enabled real/full-name display across chats, directories, and avatars.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 9, 3, 15, 0)
    },
    {
      id: 'ann-rel-v14',
      releaseId: 'rel-v14-client-tools-auto-releases',
      dateKey: '2026-12-09',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v14 — Interactive Client Tools Quick Links (By Client & SOP Workflow) & Automatic Production Release Sync',
      body: 'SOP Quick Links & Always-Current Release Notes:\n• Added a dedicated Client Tools → Quick Links section directly under FI02 Simulation in the left sidebar, grouping real portals by Client and Workflow from the SOPs (Final Inspection, Invoice, Permit Application, Auditing, Mailing, plus Solari Shared portals).\n• Added instant client/workflow filtering, live search, expandable SOP step checklists, quick URL copy, personal pinned links, and manager add/edit/delete controls.\n• Upgraded Production Workers and client store sync to fetch releases.json from every newly deployed commit automatically so ERP Releases always stays current on every release.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 9, 6, 15, 0)
    },
    {
      id: 'ann-rel-v15',
      releaseId: 'rel-v15-timeclock-edit-sync-fix',
      dateKey: '2026-12-09',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v15 — Timeclock Edit Cloud Persistence Fix',
      body: 'Timeclock & WFM Edit Reliability:\n• Fixed an issue where manager timeclock edits (including edits from WFM Schedules user drill-down), billable toggles, approvals, and workflow hour overrides reverted on hard refresh.\n• Shift-mutating actions now mark shifts dirty (`updatedAt` + `dirtyShiftIds`) and flush immediately to Cloudflare D1 so changes persist cleanly across refreshes.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 9, 7, 0, 0)
    },
    {
      id: 'ann-rel-v16',
      releaseId: 'rel-v16-live-status-sync-retry',
      dateKey: '2026-12-09',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v16 — Automatic Live Status & Break Cloud Sync Recovery',
      body: 'Live Status & Break Sync Reliability:\n• Added automatic Clerk session token refresh (`skipCache: true`) and retry on HTTP 401 responses so long shifts or idle breaks never drop status updates.\n• Added exponential-backoff retry and `localStorage` persistence for pending dirty shifts so failed Live Status / Break updates automatically recover on poll, window focus, reconnect, or page reload.\n• Enforced strictly monotonic shift timestamps (`updatedAt`) to prevent local clock skew from masking or dropping recent status updates.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 9, 19, 30, 0)
    },
    {
      id: 'ann-rel-v17',
      releaseId: 'rel-v17-eod-clockout-pacific-business-summary',
      dateKey: '2026-12-09',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v17 — EOD Clock-Out-Only Trigger, Pacific Time Default & Clickable Business Invoice Summaries',
      body: 'Invoicing EOD, Timezone & Business Summary Upgrades:\n• EOD auto-generation now triggers strictly when Jeneza clocks out (removed hourly cron auto-send on clock-in and eliminated duplicate dispatch log entries).\n• Standardized platform default timezone and EOD report bucketing/timestamps to Pacific Time (`America/Los_Angeles`), preventing PH time (`Asia/Manila`) leakage onto EOD reports.\n• Added interactive clickable Business Names Invoice Summary sections in both Operations Hub Invoice Ledger and Client Reporting (plus a dedicated Businesses tab & drill-down modal summarizing all invoices filed per business).',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 9, 21, 30, 0)
    },
    {
      id: 'ann-rel-v18',
      releaseId: 'rel-v18-sw-offline-503-fix',
      dateKey: '2026-12-09',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v18 — Service Worker 503 (Offline) Resource Loading Fix',
      body: 'Service Worker & Static Asset Reliability:\n• Hardened `sw.js` with `only-if-cached` guard, `/cdn-cgi/` bypass, single automatic retry, and `{ ignoreSearch: true }` cache matching for `?v=` versioned static assets.\n• Removed synthetic `503 (Offline)` subresource responses and mapped `/favicon.ico` on the Worker edge to `/assets/favicon.png`.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 9, 22, 20, 0)
    },
    {
      id: 'ann-rel-v19',
      releaseId: 'rel-v19-auth-signup-sync-fix',
      dateKey: '2026-12-10',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v19 — Activate / Sign Up Tab Fix & Pre-Sync 403 Prevention',
      body: 'Onboarding, Clerk Sign-Up & Cloud Sync Reliability:\n• Fixed `@clerk/ui` DOM crash (`NotFoundError: removeChild`) when switching to the Activate / Sign Up tab by using dedicated Sign-In and Sign-Up containers without synchronous node clearing.\n• Prevented pre-sync `HTTP 403 (Caller not synced in directory)` errors on `/api/chat/ws` and `/api/state` by deferring WebSocket connection and state polling until `/api/sync-user` persists the new user\'s `clerkUserId`.\n• Updated `ChatRealtime` to honor `SOLARI_CLERK_CONFIG.apiBaseUrl` (`api.solaristaffing.net`) automatically.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 10, 17, 0, 0)
    },
    {
      id: 'ann-rel-v20',
      releaseId: 'rel-v20-overbreak-logs-timesheet-details-reporting',
      dateKey: '2026-12-11',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v20 — Overbreak/Overlunch Alerts, #systemlogs Integration, Timesheet Logs & Invoice Reporting Upgrades',
      body: 'Workforce Monitoring, Timeclock Logs & Client Reporting Upgrades:\n• Overbreak & Overlunch Highlighting: Any user exceeding their Break (10m), Bio Break (5m), or Lunch Break (1h) turns red (`Overbreak` / `Overlunch`) with red row highlighting across Home, WFM Timeclock Live Status, and the topbar widget.\n• Live Activity Failure Monitoring (#systemlogs): Failed timeclock punches, status changes, and cloud sync errors now log visibly in Recent Activity Feed and dispatch to Rocket.Chat `#systemlogs` via Solari Sentinel Bot.\n• Timesheet Daily Logs Details: Every row in WFM · Timesheets now includes a `Details` button opening a chronological modal of that day\'s clock-in, breaks, workflow switches, status changes, clock-out, and audit logs.\n• Invoice Reporting & EOD Upgrades: Fixed the page-freeze when clicking a Company Breakdown row, updated EOD subject to `iPermit Invoice - End of Day Report - <Pacific Date>`, scoped the weekly itemized EOD link strictly to that week, and highlighted Avg Invoices Processed / Hour (with AHT secs below) in both Overview and EOD daily breakdowns.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 10, 22, 10, 0)
    },
    {
      id: 'ann-rel-v21',
      releaseId: 'rel-v21-eod-breakdown-subject',
      dateKey: '2026-12-11',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v21 — Clean EOD Daily Breakdown Table & Visible EOD Subject Line',
      body: 'Invoice Workflow End of Day Report Polish:\n• Removed duplicate `AHT: XXs` sub-lines from the `Avg Inv / Hr` cells in the Itemized Running Weekly Summary daily breakdown table (keeping only the hourly invoice rate, since `AHT` has its own dedicated column).\n• Added the outgoing email `Subject` (`iPermit Invoice - End of Day Report - <Pacific Date>`) directly to the EOD Report modal header and aligned fallback subject strings across the Store, Dedicated Apps Script Mailer, and Workers.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 10, 22, 35, 0)
    },
    {
      id: 'ann-rel-v22',
      releaseId: 'rel-v22-server-canonical-eod-autorefresh',
      dateKey: '2026-12-11',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v22 — Server-Canonical EOD Report Generation & Auto-Refresh on New Releases',
      body: 'Guaranteed Updated EOD Format & Live Bundle Freshness:\n• Server-Canonical EOD Generation: `/api/reporting/send-eod-email` across all Cloudflare Workers now always generates the canonical v22 EOD report server-side (Pacific Time date subject `iPermit Invoice - End of Day Report - <YYYY-MM-DD>`, `AVG INVOICES / HR` KPI card, and clean `Itemized Running Weekly Summary` daily breakdown with separate `Avg Inv / Hr` and `AHT` columns), preventing stale browser tabs from ever emailing an old layout.\n• Clock-Out Sync Ordering: Automatic EOD dispatch on clock-out now waits for `pushStateToCloud()` so the latest shift clock-out timestamp is persisted before server generation.\n• Safe Auto-Refresh Check: Long-running open ERP tabs now check `/releases.json` periodically and on tab focus, safely reloading when idle or prompting with a toast when a new production release is live.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 11, 14, 50, 0)
    },
    {
      id: 'ann-rel-v23',
      releaseId: 'rel-v23-emp-export-recruitcaster-ats-upgrade',
      dateKey: '2026-12-12',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v23 — Employee Directory CSV Export, RecruitCaster Board & Recruitment Hub Upgrades',
      body: 'Employees, Announcement Board & Recruitment Hub Enhancements:\n• Employee Directory CSV Export: Added Client filter and one-click `Export CSV` extraction in Employees with ID, full name, department, assigned client, workflows, manager, and dates.\n• Announcement Board & RecruitCaster: Restricted `ERP Releases` strictly to Admins/CEO, added the dedicated `RecruitCaster` recruitment updates board, and introduced Solari-branded `@all` Job Opening cards linked straight to Recruitment Hub.\n• Recruitment Hub (ATS) Upgrades: Replaced Resume attachment on requisitions with Job Description upload & summary, categorized requisitions into `Open`, `On Hold`, `Canceled`, and `Closed` (auto-closing once all seats are Hired), categorized Candidate Pipeline Stages per Client with Client Workflow badges on every card, and auto-broadcasts an `@all` fancy RecruitCaster modal & post whenever a requisition opens.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 12, 3, 5, 0)
    },
    {
      id: 'ann-rel-v24',
      releaseId: 'rel-v24-compact-reqs-training-archive-recruitcaster',
      dateKey: '2026-12-12',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v24 — Compact Requisition Previews, Training Date Auto-Archive & RecruitCaster Archiving',
      body: 'Recruitment Hub & RecruitCaster Refinements:\n• Compact Requisition Previews: Replaced tall requisition blocks with compact summary cards (`Copy Link` + `Details ↗`) opening a dedicated Requisition Details modal with Job Description downloads, inline status switching, salary/stipend info, and RecruitCaster status.\n• Candidate Details Alignment & Training Start Date: Candidate Details now display and sync Client & Client Workflow directly from the assigned Requisition plus a `Training Start Date` field. On/after that date, Hired candidates automatically archive into `📦 Archived Hires` while still keeping filled Requisitions `Closed`.\n• RecruitCaster Auto-Close & Archive: Once all hires for a requisition are fulfilled (or canceled), its linked RecruitCaster post automatically closes and archives into the `📦 Archived` toggle view, with editing & deletion restricted strictly to Admin and CEO roles.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 12, 4, 15, 0)
    },
    {
      id: 'ann-rel-v25',
      releaseId: 'rel-v25-ats-hire-sync-ceo-daryl-llorca',
      dateKey: '2026-12-12',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v25 — Requisition & RecruitCaster Hired Sync and Official CEO Standardization (Daryl Llorca)',
      body: 'Recruitment Sync & Executive Governance Updates:\n• Automatic Requisition & RecruitCaster Sync: Hired counts and remaining openings now auto-sync across Recruitment Hub requisitions, RecruitCaster announcement cards and bodies (`remaining of total · hired`), unlinked candidates matching Client & Workflow, and live cloud merges.\n• Official CEO Position & Contracts: Standardized Daryl Llorca as Solari Staffing CEO across the employee directory, role normalization, Independent Contractor Agreements, CEO Counter-Signature workflows, and public e-sign portals (updating legacy contracts previously listing JP Zapanta).',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 12, 5, 55, 0)
    },
    {
      id: 'ann-rel-v26',
      releaseId: 'rel-v26-fi-outbound-call-queue',
      dateKey: '2026-12-12',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v26 — iPermit Final Inspection California Outbound Call Queue (0 Calls)',
      body: 'Operations Hub · iPermit Final Inspection Outbound Queue:\n• Workflow Dropdown & Quick Launch: Switched seamlessly between Standard Final Inspection and `📞 Outbound Call Queue — CA (0 Calls)` directly inside Operations Hub → iPermit Final Inspection.\n• Strict California 0-Call Seed & CSV Import: Preloaded 529 unique California `0`-call Assigned City jobs from the ARS Jobs attachment, with multi-line CSV re-import automatically filtering out non-zero calls, non-CA addresses, and blank Assigned Cities.\n• Multi-App Ready Card & 1-Click Dispositions: Displays copyable Job # & Street Address, Assigned City, Homeowner, Company, readiness pills, and a clean 3-input form (`Scheduled / Callback Date`, `Textline SMS Sent ✓`, short note) plus 1-click disposition buttons that increment call count (`0 → 1`), log AHT, sync to cloud, and claim the next CA job.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 12, 7, 30, 0)
    },
    {
      id: 'ann-rel-v27',
      releaseId: 'rel-v27-sync-hubs-billables-eod',
      dateKey: '2026-12-18',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v27 — Live Sync Fix, Client Hub & HR Hub, 8h Billable Cap, EOD Fix & US VPN Seats',
      body: 'Platform Release v27 Highlights:\n• Permanent Live Sync & Auth Fix: Delta-only state uploads (`PUT /api/state`), conditional `?since=` reads, KV `/api/blobs` offloading for attachments/resumes, proactive <25s Clerk JWT refresh, and 90s Worker leeway eliminate Token Expired retry loops.\n• Home & Navigation Overhaul: Scoped Recent Activity Feed to own updates (all updates visible to Admin/CEO only), removed Client Tools Quick-Links, added My Approved Timesheet Summary, renamed Client Tools → Client Hub (moving FI02 Simulation & adding Workflow Resources with SOP Builder and Client Training Materials), and renamed Employee Management → HR Hub.\n• Reporting, Schedules & 8h Billable Cap: Scoped Automated EOD to Invoice workflow with server-side clock-out dispatch, added Schedule workflow filter & sort, replaced cadence with Payroll Cut-off & All Statuses filter, added 8-hour daily billable cap with Manager >8h excess approval + Shift Details modal.\n• HR Hub, Team Chat & US VPN Seats: Added Wise Account & multi-file attachment uploads on Employees, Recruitment Fail status, Rejected auto-archive, HR Recruitment Notes, stripped salary details from `/apply`, disabled unused Rocket.Chat VideoConf banners, and provisioned us6–us11 dedicated US VPN browser seats.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 18, 2, 0, 0)
    },
    {
      id: 'ann-rel-v28',
      releaseId: 'rel-v28-wireguard-vpn-hr-hub',
      dateKey: '2026-12-18',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v28 — Self-Hosted US WireGuard VPN Integration in HR Hub & Auto-Revocation',
      body: 'Platform Release v28 Highlights:\n• Personal US VPN Card in HR Hub: HR, Managers & Admins can provision dedicated WireGuard peers (`us-vpn.solaristaffing.net:51820`), download individual `.conf` profiles, toggle Enable/Disable live, or revoke peers from Employee Profile → Overview without interrupting any other agent.\n• Self-Service Employee `.conf` Download: Active employees with an assigned US WireGuard peer can securely download their own `.conf` profile directly from their Overview profile.\n• Auto-Revocation & HTTPS Admin: Setting an employee to Terminated or Suspended automatically disables their WireGuard tunnel server-side; VPN Admin console is reachable at `https://vpn-admin.solaristaffing.net`.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 18, 6, 0, 0)
    },
    {
      id: 'ann-rel-v29',
      releaseId: 'rel-v29-bulletproof-timeclock-sync',
      dateKey: '2026-12-18',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v29 — Dedicated Timeclock Sync Endpoint, Wake-From-Sleep JWT Recovery & Sentinel Precision',
      body: 'Platform Release v29 Highlights:\n• Dedicated Timeclock Fast-Path (`POST /api/timeclock/sync`): Clock In, Breaks, Workflow switches, and Clock Out now upload only dirty shifts (~2 KB) to an isolated shift-only endpoint, completely decoupled from full-state HR/VPN/CRM merges.\n• Wake-From-Sleep & Reconnect Auto-Recovery: Automatically refreshes Clerk sessions and flushes queued timeclock punches on laptop wake or Wi-Fi reconnect, backed by 180s JWT leeway, double 401 token retry, and transparent 409/network auto-retry.\n• Accurate `#systemlogs` Sentinel Alerts: Eliminated false-positive single-blip spam (alerts only after 3 consecutive failed sync cycles) and ensured Rocket.Chat `#systemlogs` always prints exact failure diagnostics.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 18, 6, 30, 0)
    },
    {
      id: 'ann-rel-v30',
      releaseId: 'rel-v30-command-center-killswitch',
      dateKey: '2026-12-18',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v30 — Personal Executive Command Center, Auto-Failover Watchdog & Emergency Killswitch',
      body: 'Platform Release v30 Highlights:\n• Personal Command Center (Executive / Admin Only): Consolidated all Solari operational infrastructure into a single control panel under Access Level → Command Center with live health status and 1-click ON/OFF toggles for WireGuard VPN, Los Angeles Residential ISP Proxy, Legacy US Browser Seats, Team Chat & Jitsi Video, Automated Invoice EOD, and Cloud Sync.\n• 30-Second Auto-Failover Watchdog & Emergency Killswitch: Automatically reverts WireGuard agents from Residential Proxy to Direct Vultr US if the proxy fails health checks (and auto-heals on recovery), plus 1-click Emergency Killswitch to revert routing and pause all VPN peers with instant restore.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 18, 7, 0, 0)
    },
    {
      id: 'ann-rel-v31',
      releaseId: 'rel-v31-timecard-drilldown-command-center-health',
      dateKey: '2026-12-18',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v31 — Timesheet & Billables Timecard Drilldown + Command Center Health Meter & Bot Alerts Tab',
      body: 'Platform Release v31 Highlights:\n• Consolidated Cut-off Hours & Timecard Drilldown: Approval Center · Timesheet & Billables now rolls up total hours per employee for the chosen Payroll Cut-off. Click Timecard to open the schedule drilldown and per-day approvals, then click Details on any day for full chronological daily timeclock logs.\n• Command Center Bot Alerts Tab: Solari Sentinel Bot alerts now route out of Rocket.Chat #systemlogs directly into a dedicated Bot Alerts tab inside Command Center (with optional #systemlogs mirror toggle).\n• Live Connectivity & System Health Meter: Real-time 0–100% health score across ERP API/D1, WireGuard VPN, US Residential Proxy, VPS Watchdog, and Team Chat with latency probes, connectivity-drop counts, and 30s health trend history.',
      author: 'Solari ERP Team · Release Notes',
      createdAt: Date.UTC(2026, 11, 18, 8, 45, 0)
    },
    {
      id: 'ann-rel-v32-qa',
      releaseId: 'rel-v32-fi-workspace-airtable-qa',
      dateKey: '2026-12-18',
      pinned: false,
      category: 'ERP Releases',
      title: 'Release v32 (QA Preview) — Operations Hub: Final Inspections Flight Path, Locked Date, Follow-Up Alerts & Airtable Codebook',
      body: 'QA Preview Release v32 Highlights:\n• Structured Final Inspections Flight Path: Dedicated intake form with Locked Today PT Date (non-editable), Job#, Address, Phone number, Preferred & Backup Dates, Homeowner Name, Ladder, System Location, Gate Code, Inspector Required, Permit#, Permit Status, Disposition dropdown, and Call Tags.\n• Automatic Follow-Up Alerts & 1-Week Rule Guardrails: Tagging or dispositioning a job for callback, HERS hold, ladder confirmation, or OG permit duplicate automatically flags an actionable Follow-Up Alert strip inside Operations Hub.\n• Right-Panel Airtable Codebook (Search & Find + Call Script + Embed): Instant city/contractor rule lookup (including Out-of-State VPN checks like Lexington, MA OpenGov), Sample Call Flow script, and 1-click auto-filled SMS/Voicemail/Email/External Notes templates.',
      author: 'Solari ERP Team · QA Preview',
      createdAt: Date.UTC(2026, 11, 18, 9, 30, 0)
    },
    {
      id: 'ann-rel-v31-qa-airtable-fi-fix',
      releaseId: 'rel-v31-qa-airtable-fi-fix',
      dateKey: '2026-12-19',
      pinned: false,
      category: 'ERP Releases',
      title: 'QA Update — Final Inspection Contractor Lookup (CS-103140) & Airtable View Deep-Links',
      body: 'QA Final Inspection & Airtable Read-Only Fixes:\n• Exported Solari.Store.isCloudSyncEnabled and getApiBaseUrl so live 5s Airtable sync and Contractor Code search always run on qa.solaristaffing.net.\n• Added prefix-tolerant Contractor Code matching (e.g. CS-103140 ↔ 103140) and secondary read-only fallback to CONTRACTORS GUIDE.\n• Added Airtable view IDs (/viw.../) to every generated Airtable record URL so clicking Open in Airtable loads directly without 404s.',
      author: 'Solari ERP Team · QA Preview',
      createdAt: Date.UTC(2026, 11, 18, 19, 35, 0)
    },
    {
      id: 'ann-rel-v32-qa-contractor-overview-fu-modal',
      releaseId: 'rel-v32-qa-contractor-overview-fu-modal',
      dateKey: '2026-12-19',
      pinned: false,
      category: 'ERP Releases',
      title: 'QA Update — Contractor Overview (Auto-Matched Only) & Modal Follow-Up Ledger',
      body: 'QA Final Inspection UI Enhancements:\n• Added dedicated Contractor Overview tab showing ONLY the auto-matched outputs for the active Contractor Code and Job Address (no unrelated codebook rows).\n• Upgraded Follow-Up Ledger into a spacious wide modal with KPI summary pills, My Jobs Only toggle, filter pills, uncrowded 5-column layout, and expandable Details rows.',
      author: 'Solari ERP Team · QA Preview',
      createdAt: Date.UTC(2026, 11, 18, 20, 30, 0)
    },
    {
      id: 'ann-rel-v33-qa-fi-sections-templates-summary',
      releaseId: 'rel-v33-qa-fi-sections-templates-summary',
      dateKey: '2026-12-19',
      pinned: false,
      category: 'ERP Releases',
      title: 'QA Update — Inspection Workspace Sections, Templates, Summary & Auto-Clear',
      body: 'QA Inspection Workspace UI & Workflow Updates:\n• Contractor Overview is now default at the top with Auto-Match Address first, followed immediately by Contractor Notes.\n• Opening a new job automatically clears/resets all fields, notes, tags, and matched contractor state.\n• Reorganized form into 3 collapsible sections: 1. H/O Information Page, 2. Inspection Details (with new Job Source, Inspection Type & Scheduling Channel fields), and 3. Summary.\n• Summary includes editable auto-filled Templates (Scheduled for Phone Call & Future Date), Call Log / Municipal Contact notes, Copy Job Summary, Copy 6-Item External Notes, and new Copy Inspection Summary (1–9 format).',
      author: 'Solari ERP Team · QA Preview',
      createdAt: Date.UTC(2026, 11, 18, 21, 0, 0)
    },
    {
      id: 'ann-rel-v34-qa-permit-app-siteplan-pdf',
      releaseId: 'rel-v34-qa-permit-app-siteplan-pdf',
      dateKey: '2026-12-19',
      pinned: false,
      category: 'ERP Releases',
      title: 'QA Update — Permit Application Airtable Auto-Match, Site Plan Generator & PDF Reader/Editor',
      body: 'QA Permit Application Reconstruction:\n• Rebuilt Permit Application with Job ID, Contractor ID, and Address connected to the same 5s read-only Airtable auto-search & Contractor Overview (Auto-Match Address first, Contractor Notes second) as Final Inspection.\n• Built interactive Site Plan Generator with Photo Upload, Clipboard Paste (Ctrl+V), Image URL, Google Maps link, and Satellite Auto-Fetch. Clicking Done Import auto-traces roof geometry & red markers into an editable architectural plan (REAR/FRONT/SIDE PL, SFR, Equipment units + leader callout, 4 setback arrows, North arrow, Street curb lines) and saves directly as US Letter PDF.\n• Integrated Permit Policies PDF Reader & Editor supporting Open/Upload PDF, Sample Policy Guide, Text, Highlight, Whiteout, Freehand/Signature, Checkmark/X/Date stamps, Rotate, Zoom, Print, and Save Edited PDF.',
      author: 'Solari ERP Team · QA Preview',
      createdAt: Date.UTC(2026, 11, 18, 22, 0, 0)
    },
    {
      id: 'ann-rel-v35-qa-digital-siteplan-pages-gemini',
      releaseId: 'rel-v35-qa-digital-siteplan-pages-gemini',
      dateKey: '2026-12-19',
      pinned: false,
      category: 'ERP Releases',
      title: 'QA Update — Digital Site Plan Module (Google Earth, Pages-Style Vector Editor, Gemini Auto-Draw & Clear All)',
      body: 'QA Permit Application Digital Site Plan Module:\n• Google Earth & View Switching: Direct address-targeted Google Earth & Street View access alongside dual Aerial Scan + Contractor Property Map importers and interactive Distance Ruler (ft) with 1-click Apply Rear/Front/Left/Right setback buttons.\n• Apple Pages-Style Vector Canvas: Every component (Header w/ auto "like for like" scope rule, Property Lines, Building Footprint, Filled Equipment Shapes, Rotatable North Arrow, Setback Arrows, Street Lines/Names, Text & Distance Labels) is an individual object with Drag, Resize, Rotate, Coordinate Readout (in), Copy/Paste/Duplicate, Undo/Redo, Style/Arrange Inspector, and preset labels.\n• Draw Site Plan with Gemini & Clear All: 1-click Gemini automated drawing (POST /api/ai/generate-site-plan with seamless local vision fallback) plus Clear All with confirmation & Undo safeguard.\n• Pre-Export Check & Naming: Exports US Letter PDF named "[Job Number] Site Plan.pdf" after confirming Job ID, Homeowner, Address & Scope.',
      author: 'Solari ERP Team · QA Preview',
      createdAt: Date.UTC(2026, 11, 18, 22, 50, 0)
    },
    {
      id: 'ann-rel-v36-qa-gemini-siteplan-auth-fix',
      releaseId: 'rel-v36-qa-gemini-siteplan-auth-fix',
      dateKey: '2026-12-19',
      pinned: true,
      category: 'ERP Releases',
      title: 'QA Fix — Gemini Auto-Draw Auth Token (401 Fix) & gemini-3.5-flash-lite Live Integration',
      body: 'Fixed HTTP 401 when clicking Draw Site Plan with Gemini by routing requests through Solari.Store.generateAiSitePlan (using cloudFetchJson + automatic Clerk session token refresh retry) and updating the live model badge to gemini-3.5-flash-lite.',
      author: 'Solari ERP Team · QA Preview',
      createdAt: Date.UTC(2026, 11, 18, 23, 8, 0)
    }
  ];

  Solari.Data = {
    TIMEZONES: UNIQUE_TIMEZONES,
    ERP_RELEASE_CATALOG: ERP_RELEASE_CATALOG,
    HOME_CLOCK_ZONES: HOME_CLOCK_ZONES,
    LOGIN_STATUSES: LOGIN_STATUSES,
    BREAK_TYPES: BREAK_TYPES,
    CLIENTS: CLIENTS,
    PROJECTS: PROJECTS,
    SOLARI_MANAGEMENT_WORKFLOWS: SOLARI_MANAGEMENT_WORKFLOWS,
    WORKSPACE_PLAYBOOKS: WORKSPACE_PLAYBOOKS,
    PTO_TYPES: PTO_TYPES,
    ACCESS_ROLES: ACCESS_ROLES,
    DEFAULT_CLIENT_TOOLS: DEFAULT_CLIENT_TOOLS,
    localTimezone: localTz,
    createCleanState: createCleanState,
    createSeedState: createSeedState
  };
})(window);
