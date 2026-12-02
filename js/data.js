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
    { id: 'short-15', name: '15-Min Break', expectedMinutes: 15, paid: true, description: 'Paid rest break (15m standard)' },
    { id: 'lunch-30', name: 'Lunch Break', expectedMinutes: 30, paid: false, description: 'Unpaid meal period (30m)' },
    { id: 'bio-10', name: 'Bio Break', expectedMinutes: 10, paid: true, description: 'Quick paid bio break (10m)' },
    { id: 'meal-60', name: 'Extended Meal Break', expectedMinutes: 60, paid: false, description: 'Unpaid full lunch hour (60m)' }
  ];

  var CLIENTS = [
    { id: 'Solari', name: 'Solari', subtitle: 'Internal Operations, Leadership & BPO', defaultBillable: false, defaultRate: 0 },
    { id: 'iPermit', name: 'iPermit', subtitle: 'Client Permitting & Inspection Workflows', defaultBillable: true, defaultRate: 95 },
    { id: 'WVA', name: 'Wisconsin Vision Associates, Inc.', subtitle: 'Prescription Verification & Customer Service', defaultBillable: true, defaultRate: 11 }
  ];

  var PROJECTS = [
    { id: 'solari-administrative', client: 'Solari', name: 'Administrative', defaultBillable: false, rate: 0 },
    { id: 'solari-ceo', client: 'Solari', name: 'CEO', defaultBillable: false, rate: 0 },
    { id: 'solari-manager', client: 'Solari', name: 'Manager', defaultBillable: false, rate: 0 },
    { id: 'solari-training', client: 'Solari', name: 'Training', defaultBillable: false, rate: 0 },
    { id: 'solari-bpo-practice', client: 'Solari', name: 'BPO Business Practice', defaultBillable: false, rate: 0, isBpoPractice: true },

    { id: 'ipermit-final-inspection', client: 'iPermit', name: 'Final Inspection', defaultBillable: true, rate: 95 },
    { id: 'ipermit-auditing', client: 'iPermit', name: 'Auditing', defaultBillable: true, rate: 95 },
    { id: 'ipermit-invoice', client: 'iPermit', name: 'Invoice', defaultBillable: true, rate: 85 },
    { id: 'ipermit-mailing', client: 'iPermit', name: 'Mailing', defaultBillable: true, rate: 80 },
    { id: 'ipermit-permit-application', client: 'iPermit', name: 'Permit Application', defaultBillable: true, rate: 105 },

    { id: 'wva-pvr', client: 'Wisconsin Vision Associates, Inc.', name: 'Prescription Verification', defaultBillable: true, rate: 9 },
    { id: 'wva-csr-verify', client: 'Wisconsin Vision Associates, Inc.', name: 'Customer Service Verification (mid)', defaultBillable: true, rate: 11 },
    { id: 'wva-csr-orders', client: 'Wisconsin Vision Associates, Inc.', name: 'Customer Service Orders (sr)', defaultBillable: true, rate: 12.5 }
  ];

  var PTO_TYPES = [
    { id: 'vacation', label: 'Vacation / Annual Leave', annualHours: 120 },
    { id: 'sick', label: 'Sick Leave', annualHours: 64 },
    { id: 'personal', label: 'Personal / Floating Day', annualHours: 24 }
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
        'Clock in & out via Select Active Context (Solari / iPermit / WVA workflows)',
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
        'view_team_timesheets', 'view_attendance', 'manage_schedules', 'dispatch_alerts', 'log_manual_shift'
      ],
      actions: [
        'All Agent actions plus WFM Schedules roster assignment across timezones',
        'View team timesheets and log manual shifts for missed punches',
        'Dispatch previous-day total hours notifications to agents'
      ],
      limitations: [
        'Cannot approve/decline PTO or approve payroll timesheets',
        'Cannot toggle billable rates, edit CRM deals, or create Workorders',
        'Cannot add, revoke, or delete users in Access Management'
      ]
    },
    {
      id: 'Manager',
      name: 'Manager',
      badgeClass: 'role-manager',
      description: 'Operations & Delivery Manager control over schedules, timesheet approvals, billables, and team hiring.',
      viewCount: 10,
      actionCount: 15,
      permissions: [
        'clock_self', 'take_breaks', 'request_pto', 'view_own_timesheet', 'view_own_alerts',
        'view_team_timesheets', 'view_attendance', 'manage_schedules', 'approve_timesheets',
        'view_pto_team', 'approve_pto', 'edit_billable', 'log_manual_shift', 'delete_shift',
        'dispatch_alerts', 'view_employees', 'add_users', 'view_recruitment', 'view_billables', 'view_crm'
      ],
      actions: [
        'Approve / Reject timesheets and Approve / Decline team PTO requests',
        'Assign team schedules, toggle billable status, and view Billables & Pipeline CRM',
        'View Employee Directory, manage Recruitment candidates, and onboard employees'
      ],
      limitations: [
        'Cannot revoke/delete user profiles in Access Management',
        'Cannot grant or revoke Admin, HR, or CEO access levels',
        'Cannot sign executive Workorders'
      ]
    },
    {
      id: 'HR',
      name: 'HR',
      badgeClass: 'role-hr',
      description: 'People Operations governance for Employee Directory, Recruitment Hub, PTO, announcements, and onboarding.',
      viewCount: 9,
      actionCount: 13,
      permissions: [
        'clock_self', 'take_breaks', 'request_pto', 'view_own_timesheet', 'view_own_alerts',
        'view_attendance', 'view_pto_team', 'approve_pto', 'dispatch_alerts',
        'view_employees', 'view_recruitment', 'manage_recruitment', 'post_announcements',
        'view_access_management', 'add_users', 'revoke_users'
      ],
      actions: [
        'Full access to Employee Directory, profiles, compensation requests, and ESS audit trail',
        'Manage Recruitment Hub job requisitions and candidate interview stages',
        'Approve/decline PTO, post company announcements, and onboard/revoke employees'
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
        'view_pto_team', 'approve_pto', 'edit_billable', 'log_manual_shift', 'delete_shift',
        'dispatch_alerts', 'view_employees', 'view_recruitment', 'manage_recruitment',
        'post_announcements', 'view_crm', 'manage_crm', 'view_billables', 'view_workorders',
        'manage_workorders', 'view_access_management', 'add_users', 'revoke_users',
        'manage_all_roles', 'delete_users'
      ],
      actions: [
        'Full access to all Home, WFM, Employee Management, and Client Management modules',
        'Add users, grant/revoke any of the 7 access levels, and revoke/restore/delete profiles',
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
      viewCount: 11,
      actionCount: 18,
      permissions: [
        'clock_self', 'take_breaks', 'request_pto', 'view_own_timesheet', 'view_own_alerts',
        'view_team_timesheets', 'view_attendance', 'manage_schedules', 'approve_timesheets',
        'view_pto_team', 'approve_pto', 'edit_billable', 'dispatch_alerts',
        'view_employees', 'view_recruitment', 'post_announcements',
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
    var defaultTz = 'Asia/Manila';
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
          employeeId: 'EMP-2026-0001',
          idAutoAssigned: true,
          firstName: 'Chief',
          lastName: 'Executive',
          name: 'Chief Executive Officer',
          initials: 'CE',
          role: 'Chief Executive Officer',
          roleDescription: 'Employee #1 · Executive leadership & full system administrator',
          roles: ['CEO', 'Admin'],
          status: 'Active',
          createdAt: Date.now(),
          company: 'Solari',
          department: 'Executive',
          location: 'Manila',
          country: 'Philippines',
          manager: '—',
          assignedClient: 'Solari',
          assignedWorkflows: ['solari-ceo'],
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
          monthlyCompensation: 0,
          usdToPhpRate: 58.50,
          ptoAllowance: { vacation: 120, sick: 64, personal: 24 },
          notifyChannel: 'In-App + Email Notification',
          email: 'ceo@solari.work',
          certifications: [],
          allocations: []
        }
      ],
      shifts: [],
      ptoRequests: [],
      schedules: [],
      announcements: [],
      clientTools: [],
      compensationRequests: [],
      auditTrail: [],
      requisitions: [],
      candidates: [],
      crmStages: ['Lead In', 'Contact Made', 'Proposal Sent', 'Negotiation', 'Won', 'Lost'],
      crmDeals: [],
      workorders: [],
      customWorkflows: [],
      notifications: [],
      dismissedBannerKeys: {}
    };
  }

  function createSeedState(options) {
    if (!options || !options.withDemo) {
      return createCleanState();
    }
    var defaultTz = 'Asia/Manila';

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
        certifications: ['HIPAA Annual Compliance (Valid 2026)', 'FTC Contact Lens Rule Certification', 'iPermit Tier-2 Auditing'],
        allocations: [
          { client: 'iPermit', workflow: 'Permit Application', pct: 60 },
          { client: 'Wisconsin Vision Associates, Inc.', workflow: 'Prescription Verification', pct: 40 }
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
          { client: 'Solari', workflow: 'Administrative', pct: 100 }
        ]
      },
      {
        id: 'emp-elena',
        employeeId: '000001',
        firstName: 'Mike',
        lastName: 'Dershowitz',
        name: 'Mike Dershowitz',
        initials: 'MD',
        role: 'Chief Executive Officer & Platform Admin',
        roleDescription: 'Executive oversight across global delivery centers, Workorders, Pipeline CRM, and platform security',
        roles: ['CEO', 'Admin'],
        status: 'Active',
        createdAt: Date.now() - 365 * 86400000,
        company: 'Fair Trade Outsourcing, Inc.',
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
        email: 'mike.dershowitz@fairtradeoutsourcing.com',
        certifications: ['Executive Sponsor — HIPAA & SOC2'],
        allocations: [
          { client: 'Solari', workflow: 'CEO', pct: 100 }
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
            typeId: 'short-15',
            name: 'Short Break',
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
            projectId: 'solari-training',
            billable: false,
            rate: 0,
            startMs: createTimestampForDayOffset(-1, 15, 40, defaultTz),
            endMs: createTimestampForDayOffset(-1, 17, 10, defaultTz),
            note: 'QA & BPO playbook training'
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
            projectId: 'solari-administrative',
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
            typeId: 'meal-60',
            name: 'Extended Meal Break',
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
            projectId: 'solari-bpo-practice',
            billable: false,
            rate: 0,
            startMs: createTimestampForDayOffset(-1, 17, 0, defaultTz),
            endMs: createTimestampForDayOffset(-1, 18, 2, defaultTz),
            note: 'BPO Business Practice SOP review'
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
            projectId: 'solari-manager',
            billable: false,
            rate: 0,
            startMs: createTimestampForDayOffset(-1, 14, 30, defaultTz),
            endMs: createTimestampForDayOffset(-1, 16, 40, defaultTz),
            note: 'Manager shift scheduling & KPIs'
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
            typeId: 'short-15',
            name: 'Short Break',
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
        type: 'personal',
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
        id: 'ann-1',
        pinned: true,
        category: 'HR & Compliance',
        title: 'Annual HIPAA & FTC Contact Lens Rule Recertification',
        body: 'All Iloilo and Manila-Remote delivery agents supporting Wisconsin Vision Associates must complete the 2026 HIPAA refresher by Dec 15.',
        author: 'Samira Patel · People Operations',
        dateKey: dateKeyOffset(-1, defaultTz)
      },
      {
        id: 'ann-2',
        pinned: true,
        category: 'WFM Policy',
        title: 'Holiday Shift Differentials & Timecard Approval Cadence',
        body: 'Daily-cadence timecards must be clocked out with verified unpaid meal breaks before 6:00 PM PHT for next-morning digest alerts.',
        author: 'Jordan Alvarez · Workforce Ops',
        dateKey: dateKeyOffset(-2, defaultTz)
      },
      {
        id: 'ann-3',
        pinned: false,
        category: 'Client Operations',
        title: 'iPermit Portal v4.2 Queue Routing Update',
        body: 'Permit Application and Final Inspection tickets now share unified SLA tags. Use the Client Tools launcher on Home to access the updated portal.',
        author: 'Priya Nair · QA Supervisor',
        dateKey: dateKeyOffset(-4, defaultTz)
      }
    ];

    var clientTools = [
      { id: 'tool-1', name: 'iPermit Portal', client: 'iPermit', tag: 'Production', url: 'https://ipermit.example.com', desc: 'Permit intake, auditing & inspection queue' },
      { id: 'tool-2', name: 'WVA Rx Verification', client: 'WVA', tag: 'HIPAA Secure', url: 'https://wva.example.com', desc: 'Prescription verification & order tracking' },
      { id: 'tool-3', name: 'Solari SOP Knowledge Base', client: 'Solari', tag: 'Playbooks', url: 'https://kb.solari.work', desc: 'BPO workflows, QA rubrics & escalation scripts' },
      { id: 'tool-4', name: 'Zendesk / Helpdesk', client: 'Shared', tag: 'Ticketing', url: 'https://support.solari.work', desc: 'Omnichannel customer ticket workspace' },
      { id: 'tool-5', name: 'RingCentral / Dialer', client: 'Shared', tag: 'Voice', url: 'https://voice.solari.work', desc: 'Inbound & outbound CSR voice console' },
      { id: 'tool-6', name: 'Payroll & ESS Portal', client: 'Solari', tag: 'HRIS', url: 'https://ess.solari.work', desc: 'Payslips, tax forms & benefit elections' }
    ];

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
      { id: 'req-1', title: 'Prescription Verification Specialist (Iloilo)', department: 'Delivery', client: 'Wisconsin Vision Associates, Inc.', location: 'Iloilo, PH', openings: 5, status: 'Open', hiringManager: 'Jordan Alvarez' },
      { id: 'req-2', title: 'Permit Application Analyst', department: 'Delivery', client: 'iPermit', location: 'Manila - Remote', openings: 3, status: 'Open', hiringManager: 'Priya Nair' },
      { id: 'req-3', title: 'QA Calibration Specialist', department: 'Compliance', client: 'Solari', location: 'Iloilo, PH', openings: 1, status: 'Interviewing', hiringManager: 'Samira Patel' }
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
      { id: 'deal-1', title: 'WVA WO #12 — Seasonal PVR Expansion', client: 'Wisconsin Vision Associates, Inc.', value: 24500, stage: 'Negotiation', closeDate: dateKeyOffset(12, defaultTz), owner: 'Mike Dershowitz', activity: 'Today · Redline call' },
      { id: 'deal-2', title: 'iPermit — Municipal Batch Auditing Pod', client: 'iPermit', value: 38000, stage: 'Proposal Sent', closeDate: dateKeyOffset(18, defaultTz), owner: 'Jordan Alvarez', activity: 'Due tomorrow · Pricing follow-up' },
      { id: 'deal-3', title: 'Apex Logistics — Back-Office Invoice Pod', client: 'Apex Logistics', value: 19200, stage: 'Contact Made', closeDate: dateKeyOffset(25, defaultTz), owner: 'Mike Dershowitz', activity: 'Scheduled · Discovery demo' },
      { id: 'deal-4', title: 'Northstar Health — Claims QA Team (6 FTE)', client: 'Northstar Health', value: 52000, stage: 'Lead In', closeDate: dateKeyOffset(35, defaultTz), owner: 'Samira Patel', activity: 'New inbound inquiry' },
      { id: 'deal-5', title: 'WVA WO #11 — 41 FTE Renewal', client: 'Wisconsin Vision Associates, Inc.', value: 70324.5, stage: 'Won', closeDate: dateKeyOffset(-3, defaultTz), owner: 'Mike Dershowitz', activity: 'Executed & Live' }
    ];

    var workorders = [
      {
        id: 'wo-11',
        woNumber: '11',
        headerTitle: 'Work Order # 11  |  Fair Trade Outsourcing, Inc. & Wisconsin Vision Associates, Inc.',
        date: '6/5/2026',
        clientName: 'Wisconsin Vision Associates, Inc.',
        companyName: 'Fair Trade Outsourcing, Inc.',
        incorporatedInto: 'That MASTER SERVICE AGREEMENT for DEDICATED STAFF ("Agreement") between the parties',
        originalContractDated: 'November 11, 2022',
        deliveryCenter: 'Philippines',
        revokesNote: 'WO # 11 (Revokes WO # 10, dated 05/04/2026)',
        workflowsIntro: 'Fair Trade Outsourcing ("FTO") shall execute the following Client workorders, as agent for and on behalf of client, under its existing contract with Client as referenced above. These workflows shall be:',
        workflows: [
          { num: 1, name: 'Prescription Verification', branch: 'Iloilo', rate: '$9/hour', prodKpi: '20/hour', qualKpi: '95% / 98% after 90 days', otherKpi: 'Attendance KPI 95%' },
          { num: 2, name: 'Customer Service Verification (mid)', branch: 'Iloilo', rate: '$11/hour', prodKpi: '4 min AHT', qualKpi: '90%', otherKpi: 'Attendance KPI 95%' },
          { num: 3, name: 'Customer Service Orders (sr)', branch: 'Iloilo', rate: '$12.5/hour', prodKpi: '7 min AHT', qualKpi: '90%', otherKpi: 'Attendance KPI 95%' },
          { num: 4, name: 'Team Lead', branch: 'Iloilo', rate: '$13/hour', prodKpi: 'n/a', qualKpi: 'n/a', otherKpi: '' }
        ],
        penalties: 'Two or more PVR failed KPI\'s in a rolling 90-day period results in: Client\'s advance written notice to terminate the work order without penalty moves down to a 30-day advance notice requirement.',
        staffIntro: 'We\'ll provide the following staff with the following skills, and rates:',
        staffRows: [
          { num: 1, workflow: 'Prescription Verification', ftes: 22, location: 'Philippines', minHoursWk: 880, hourlyRate: 9.00, monthlyBudget: 34254.00, billingPeriod: 'monthly', startDate: 'n/a' },
          { num: 1, workflow: 'Prescription Verification - Fixed Term', ftes: 4, location: 'Philippines', minHoursWk: 160, hourlyRate: 9.00, monthlyBudget: 6228.00, billingPeriod: 'monthly', startDate: '5/18/2026 - 11/18/2026' },
          { num: 1, workflow: 'Prescription Verification - Fixed Term', ftes: 3, location: 'Philippines', minHoursWk: 120, hourlyRate: 9.00, monthlyBudget: 4671.00, billingPeriod: 'monthly', startDate: '6/29/2026 - 12/1/2026' },
          { num: 2, workflow: 'Customer Service Verifications', ftes: 4, location: 'Philippines', minHoursWk: 160, hourlyRate: 11.00, monthlyBudget: 7612.00, billingPeriod: 'monthly', startDate: 'n/a' },
          { num: 3, workflow: 'Customer Service Order', ftes: 5, location: 'Philippines', minHoursWk: 200, hourlyRate: 12.50, monthlyBudget: 10812.50, billingPeriod: 'monthly', startDate: 'n/a' },
          { num: 4, workflow: 'Team Lead', ftes: 3, location: 'Philippines', minHoursWk: 120, hourlyRate: 13.00, monthlyBudget: 6747.00, billingPeriod: 'monthly', startDate: 'n/a' }
        ],
        termsCompliance: '• Comply with HIPAA rules and regulations and FTC Contact Lens Rule.\n• All agents will participate in the annual HIPAA Compliance Training facilitated by WVA.',
        termsNotAuthorized: 'N/A',
        termsSchedule: 'Client and FTO shall agree on a work schedule for Agents that is mutually agreeable and shall, in the best judgment of both, allow for successful execution of the Workflows. FTO may comply with overtime staffing requests from the client, based on projected volume of work.\n• PVR: 24-hour operations / 7 days a week (Philippines)\n• CSR Verify: 8:00 AM - 5:00 PM Central (Philippines) Mon - Fri\n• CSR Order: 8:30 AM - 5:30 PM Central (Philippines) (Must work Sat. & Mon.) No calls on Sunday',
        termsSuperseding: 'When in conflict, the contract shall always precede this Work Order.',
        termsMisc: 'Work order # is sequential against prior work orders; the original contract signed contained the first work order/scope of work.',
        executionCompanyRep: 'Mike Dershowitz, CEO',
        executionCompanySigned: 'Mike Dershowitz (Signed)',
        executionCompanyDate: '6/5/2026',
        executionClientRep: 'Dominic Ciancio, Director of Customer Operations',
        executionClientSigned: '',
        executionClientDate: '',
        status: 'Pending Client Signature'
      },
      {
        id: 'wo-12',
        woNumber: '12',
        headerTitle: 'Work Order # 12  |  Fair Trade Outsourcing, Inc. & iPermit',
        date: '11/15/2026',
        clientName: 'iPermit',
        companyName: 'Fair Trade Outsourcing, Inc.',
        incorporatedInto: 'That MASTER SERVICE AGREEMENT for DEDICATED STAFF ("Agreement") between the parties',
        originalContractDated: 'March 14, 2024',
        deliveryCenter: 'Philippines',
        revokesNote: 'WO # 12 (New Scope — Municipal Permitting Pod)',
        workflowsIntro: 'Fair Trade Outsourcing ("FTO") shall execute the following Client workorders, as agent for and on behalf of client, under its existing contract with Client as referenced above. These workflows shall be:',
        workflows: [
          { num: 1, name: 'Permit Application', branch: 'Manila - Remote', rate: '$105/hour', prodKpi: '15 files/day', qualKpi: '98%', otherKpi: 'Attendance KPI 95%' },
          { num: 2, name: 'Auditing', branch: 'Iloilo', rate: '$95/hour', prodKpi: '12 audits/day', qualKpi: '99%', otherKpi: 'Attendance KPI 95%' },
          { num: 3, name: 'Final Inspection', branch: 'Iloilo', rate: '$95/hour', prodKpi: '24 hr SLA', qualKpi: '97%', otherKpi: 'Attendance KPI 95%' }
        ],
        penalties: 'SLA breach across two consecutive monthly billing cycles triggers remediation review within 15 business days.',
        staffIntro: 'We\'ll provide the following staff with the following skills, and rates:',
        staffRows: [
          { num: 1, workflow: 'Permit Application', ftes: 3, location: 'Philippines', minHoursWk: 120, hourlyRate: 105.00, monthlyBudget: 54495.00, billingPeriod: 'monthly', startDate: '12/1/2026' },
          { num: 2, workflow: 'Auditing', ftes: 2, location: 'Philippines', minHoursWk: 80, hourlyRate: 95.00, monthlyBudget: 32870.00, billingPeriod: 'monthly', startDate: '12/1/2026' }
        ],
        termsCompliance: '• Strict adherence to municipal privacy policies and document retention schedules.',
        termsNotAuthorized: 'N/A',
        termsSchedule: '• Standard Operations: 8:00 AM - 5:00 PM PST (Philippines), Mon - Fri',
        termsSuperseding: 'When in conflict, the contract shall always precede this Work Order.',
        termsMisc: 'Work order # is sequential against prior work orders.',
        executionCompanyRep: 'Mike Dershowitz, CEO',
        executionCompanySigned: 'Mike Dershowitz (Signed)',
        executionCompanyDate: '11/15/2026',
        executionClientRep: 'Claire Bennett, VP of Permitting',
        executionClientSigned: 'Claire Bennett (Signed)',
        executionClientDate: '11/16/2026',
        status: 'Executed'
      }
    ];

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
      announcements: announcements,
      clientTools: clientTools,
      compensationRequests: compensationRequests,
      auditTrail: auditTrail,
      requisitions: requisitions,
      candidates: candidates,
      crmStages: crmStages,
      crmDeals: crmDeals,
      workorders: workorders,
      customWorkflows: [],
      notifications: [],
      dismissedBannerKeys: {}
    };
  }

  Solari.Data = {
    TIMEZONES: UNIQUE_TIMEZONES,
    HOME_CLOCK_ZONES: HOME_CLOCK_ZONES,
    LOGIN_STATUSES: LOGIN_STATUSES,
    BREAK_TYPES: BREAK_TYPES,
    CLIENTS: CLIENTS,
    PROJECTS: PROJECTS,
    PTO_TYPES: PTO_TYPES,
    ACCESS_ROLES: ACCESS_ROLES,
    localTimezone: localTz,
    createCleanState: createCleanState,
    createSeedState: createSeedState
  };
})(window);
