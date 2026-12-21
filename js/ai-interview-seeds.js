(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var SHARED_CLIPS = [
    {
      key: 'welcome',
      filename: 'welcome.mp4',
      label: 'Welcome & Rules (Before Q1)',
      targetLength: '~25 sec',
      spokenScript: "Hi there, and welcome to your initial interview with Solari Staffing. I'll be guiding you through a few quick questions today. For each question, you'll have a short moment to prepare, and then your camera and microphone will automatically record your answer while a countdown timer runs. Don't worry about being perfect—just speak clearly and naturally. When you're ready, let's get started!"
    },
    {
      key: 'listening_loop',
      filename: 'listening_loop.mp4',
      label: 'Silent Listening Loop (While Answering)',
      targetLength: '8–10 sec',
      spokenScript: '(Silent) Avatar looks warmly at the camera, blinks naturally, and gives subtle encouraging nods. Export as a seamless loop.'
    },
    {
      key: 'transition_1',
      filename: 'transition_1.mp4',
      label: 'Transition Clip 1 (Rotate)',
      targetLength: '~4 sec',
      spokenScript: "Thank you for sharing that. Let's move on to the next question."
    },
    {
      key: 'transition_2',
      filename: 'transition_2.mp4',
      label: 'Transition Clip 2 (Rotate)',
      targetLength: '~4 sec',
      spokenScript: 'Got it, thank you. Here is your next question.'
    },
    {
      key: 'transition_3',
      filename: 'transition_3.mp4',
      label: 'Transition Clip 3 (Rotate)',
      targetLength: '~4 sec',
      spokenScript: "Appreciate the detail. Let's continue."
    },
    {
      key: 'outro',
      filename: 'outro.mp4',
      label: 'Interview Outro (After Final Q)',
      targetLength: '~18 sec',
      spokenScript: "That wraps up our initial interview—thank you so much for your time today! Your responses have been safely submitted to our recruitment team. If your profile is a strong match for the role, a recruiter will reach out to you shortly for the next stage. Have a great rest of your day!"
    }
  ];

  var DEFAULT_TEMPLATES = [
    {
      id: 'tpl_agent_v1',
      level: 'agent',
      title: 'Track A — Agent Level',
      estimatedMinutes: '10–11 mins',
      isActive: true,
      welcomeVideoUrl: '',
      listeningLoopUrl: '',
      transitionVideoUrls: ['', '', ''],
      outroVideoUrl: '',
      rubricCriteria: [
        { name: 'Communication & English Fluency', weight: 30, description: 'Clarity, pronunciation, pacing, grammar, and ability to answer directly without rambling.' },
        { name: 'Customer Service Depth & De-escalation', weight: 25, description: 'Concrete years/type of CS experience; uses empathy, ownership, and clear resolution in the difficult-client scenario.' },
        { name: 'Technical & Tool Readiness', weight: 25, description: 'Comfort navigating multiple tabs/systems, Excel/Sheets proficiency (formulas, filters, lookups), and hands-on CRM/BPO tool familiarity.' },
        { name: 'Professionalism & Remote Readiness', weight: 20, description: 'Audio/video clarity, quiet environment, reliable internet/shift readiness, and realistic compensation alignment.' }
      ],
      rubricPrompt: [
        'Score the Agent candidate on a 1–5 scale using these weighted criteria:',
        '1. Communication & English Fluency (30%): Clarity, pronunciation, pacing, grammar, and ability to answer directly without rambling.',
        '2. Customer Service Depth & De-escalation (25%): Concrete years/type of CS experience; uses empathy, ownership, and clear resolution in the difficult-client scenario.',
        '3. Technical & Tool Readiness (25%): Comfort navigating multiple tabs/systems, Excel/Sheets proficiency (formulas, filters, lookups), and hands-on CRM/BPO tool familiarity.',
        '4. Professionalism & Remote Readiness (20%): Audio/video clarity, quiet environment, reliable internet/shift readiness, and realistic compensation alignment.'
      ].join('\n'),
      questions: [
        {
          id: 'agent_q1',
          sortOrder: 1,
          filename: 'agent_q1.mp4',
          topic: 'About Yourself',
          prepSeconds: 15,
          responseSeconds: 90,
          questionText: 'To start off, please tell me a little about yourself and your professional background.',
          avatarVideoUrl: ''
        },
        {
          id: 'agent_q2',
          sortOrder: 2,
          filename: 'agent_q2.mp4',
          topic: 'Customer Service Experience',
          prepSeconds: 15,
          responseSeconds: 90,
          questionText: 'What kind of customer service experience have you had so far, and how many years of experience do you have in that space?',
          avatarVideoUrl: ''
        },
        {
          id: 'agent_q3',
          sortOrder: 3,
          filename: 'agent_q3.mp4',
          topic: 'Skills & Strengths',
          prepSeconds: 15,
          responseSeconds: 90,
          questionText: 'What key skills and strengths can you offer to our team?',
          avatarVideoUrl: ''
        },
        {
          id: 'agent_q4',
          sortOrder: 4,
          filename: 'agent_q4.mp4',
          topic: 'Difficult Client Scenario',
          prepSeconds: 20,
          responseSeconds: 120,
          questionText: 'Tell me about a specific scenario where you had to deal with a difficult or upset client. How did you handle the situation, and what was the outcome?',
          avatarVideoUrl: ''
        },
        {
          id: 'agent_q5',
          sortOrder: 5,
          filename: 'agent_q5.mp4',
          topic: 'Technical, Excel & BPO/CRM Tools',
          prepSeconds: 20,
          responseSeconds: 120,
          questionText: 'On the technical side, how well-versed are you with computer navigation and Excel or Google Sheets? Please also share your experience working with different CRMs and BPO software.',
          avatarVideoUrl: ''
        },
        {
          id: 'agent_q6',
          sortOrder: 6,
          filename: 'agent_q6.mp4',
          topic: 'Remote Setup & Shift Availability',
          prepSeconds: 15,
          responseSeconds: 60,
          questionText: 'Since we support remote operations and US-based clients, can you briefly share your work-from-home setup—including your internet reliability—and your availability for US shift hours?',
          avatarVideoUrl: ''
        },
        {
          id: 'agent_q7',
          sortOrder: 7,
          filename: 'agent_q7.mp4',
          topic: 'Salary Expectations & Start Date',
          prepSeconds: 15,
          responseSeconds: 60,
          questionText: 'Finally, what are your salary expectations for this role, and how soon would you be available to start?',
          avatarVideoUrl: ''
        }
      ]
    },
    {
      id: 'tpl_supervisor_v1',
      level: 'supervisor',
      title: 'Track B — Supervisor / Team Lead Level',
      estimatedMinutes: '12–13 mins',
      isActive: true,
      welcomeVideoUrl: '',
      listeningLoopUrl: '',
      transitionVideoUrls: ['', '', ''],
      outroVideoUrl: '',
      rubricCriteria: [
        { name: 'Communication & Executive Presence', weight: 25, description: 'Clear, structured, confident tone suitable for coaching agents and speaking with clients.' },
        { name: 'People Leadership & Coaching', weight: 30, description: 'Specific, structured coaching methodology (not vague platitudes), measurable turnaround examples, balanced empathy + accountability.' },
        { name: 'KPI Ownership & Analytical Skill', weight: 25, description: 'Fluency with operational metrics (AHT, QA, SLA, adherence) and hands-on reporting in Excel/Sheets/CRMs.' },
        { name: 'Escalation Handling & Remote Management', weight: 20, description: 'Calm ownership under pressure, proactive remote monitoring habits, and realistic compensation alignment.' }
      ],
      rubricPrompt: [
        'Score the Supervisor / Team Lead candidate on a 1–5 scale using these weighted criteria:',
        '1. Communication & Executive Presence (25%): Clear, structured, confident tone suitable for coaching agents and speaking with clients.',
        '2. People Leadership & Coaching (30%): Specific, structured coaching methodology (not vague platitudes), measurable turnaround examples, balanced empathy + accountability.',
        '3. KPI Ownership & Analytical Skill (25%): Fluency with operational metrics (AHT, QA, SLA, adherence) and hands-on reporting in Excel/Sheets/CRMs.',
        '4. Escalation Handling & Remote Management (20%): Calm ownership under pressure, proactive remote monitoring habits, and realistic compensation alignment.'
      ].join('\n'),
      questions: [
        {
          id: 'sup_q1',
          sortOrder: 1,
          filename: 'sup_q1.mp4',
          topic: 'Leadership Background',
          prepSeconds: 15,
          responseSeconds: 90,
          questionText: 'Please tell me about yourself, your customer operations or BPO background, and how many years of experience you have leading a team.',
          avatarVideoUrl: ''
        },
        {
          id: 'sup_q2',
          sortOrder: 2,
          filename: 'sup_q2.mp4',
          topic: 'Coaching Underperformers',
          prepSeconds: 20,
          responseSeconds: 120,
          questionText: 'Tell me about a time you managed an underperforming agent. How did you coach them, how did you track their improvement, and what was the final result?',
          avatarVideoUrl: ''
        },
        {
          id: 'sup_q3',
          sortOrder: 3,
          filename: 'sup_q3.mp4',
          topic: 'Client Escalations',
          prepSeconds: 20,
          responseSeconds: 120,
          questionText: 'Describe a high-stakes client escalation where you had to step in. How did you de-escalate the client while also supporting and coaching your agent?',
          avatarVideoUrl: ''
        },
        {
          id: 'sup_q4',
          sortOrder: 4,
          filename: 'sup_q4.mp4',
          topic: 'KPIs, QA & Reporting',
          prepSeconds: 20,
          responseSeconds: 120,
          questionText: 'Which team KPIs—such as AHT, QA scores, attendance, or SLA adherence—have you directly owned? Walk me through how you track and report them daily using Excel, Sheets, or CRM dashboards.',
          avatarVideoUrl: ''
        },
        {
          id: 'sup_q5',
          sortOrder: 5,
          filename: 'sup_q5.mp4',
          topic: 'Remote Accountability',
          prepSeconds: 20,
          responseSeconds: 90,
          questionText: 'How do you keep a remote team engaged, productive, and accountable during shift hours without micromanaging?',
          avatarVideoUrl: ''
        },
        {
          id: 'sup_q6',
          sortOrder: 6,
          filename: 'sup_q6.mp4',
          topic: 'Systems & BPO Tech Stack',
          prepSeconds: 15,
          responseSeconds: 90,
          questionText: 'What CRM, telephony, workforce management, or ticketing platforms have you used or administered as a supervisor?',
          avatarVideoUrl: ''
        },
        {
          id: 'sup_q7',
          sortOrder: 7,
          filename: 'sup_q7.mp4',
          topic: 'Salary Expectations & Start Date',
          prepSeconds: 15,
          responseSeconds: 60,
          questionText: 'Finally, what are your salary expectations for a Supervisor role, and what is your notice period or earliest start date?',
          avatarVideoUrl: ''
        }
      ]
    },
    {
      id: 'tpl_manager_v1',
      level: 'manager',
      title: 'Track C — Manager / Operations Manager Level',
      estimatedMinutes: '13–14 mins',
      isActive: true,
      welcomeVideoUrl: '',
      listeningLoopUrl: '',
      transitionVideoUrls: ['', '', ''],
      outroVideoUrl: '',
      rubricCriteria: [
        { name: 'Executive Communication & Strategic Clarity', weight: 25, description: 'Concise, structured, boardroom-ready communication; connects tactics to business/client outcomes.' },
        { name: 'Client Management & Account Ownership', weight: 25, description: 'Proven track record owning client relationships, SLAs, retention, and difficult stakeholder conversations.' },
        { name: 'Systems Thinking & Process Scaling', weight: 25, description: 'Concrete examples building SOPs, QA programs, workforce models, or tooling improvements—not just firefighting.' },
        { name: 'Leadership-of-Leaders & Commercial Fit', weight: 25, description: 'Experience managing supervisors/TLs, data-driven decision making, and alignment on compensation/availability.' }
      ],
      rubricPrompt: [
        'Score the Manager / Operations Manager candidate on a 1–5 scale using these weighted criteria:',
        '1. Executive Communication & Strategic Clarity (25%): Concise, structured, boardroom-ready communication; connects tactics to business/client outcomes.',
        '2. Client Management & Account Ownership (25%): Proven track record owning client relationships, SLAs, retention, and difficult stakeholder conversations.',
        '3. Systems Thinking & Process Scaling (25%): Concrete examples building SOPs, QA programs, workforce models, or tooling improvements—not just firefighting.',
        '4. Leadership-of-Leaders & Commercial Fit (25%): Experience managing supervisors/TLs, data-driven decision making, and alignment on compensation/availability.'
      ].join('\n'),
      questions: [
        {
          id: 'mgr_q1',
          sortOrder: 1,
          filename: 'mgr_q1.mp4',
          topic: 'Executive Scope & Background',
          prepSeconds: 15,
          responseSeconds: 120,
          questionText: "To begin, please tell me about yourself and the largest operations or client account you've managed—including team size, leadership layers under you, and the industries you supported.",
          avatarVideoUrl: ''
        },
        {
          id: 'mgr_q2',
          sortOrder: 2,
          filename: 'mgr_q2.mp4',
          topic: 'Client Retention & Turnaround',
          prepSeconds: 25,
          responseSeconds: 120,
          questionText: 'Share an example of a challenging client relationship or an at-risk account you helped turn around. What was broken, what changes did you lead, and how did you rebuild client trust?',
          avatarVideoUrl: ''
        },
        {
          id: 'mgr_q3',
          sortOrder: 3,
          filename: 'mgr_q3.mp4',
          topic: 'Process Design & Scaling',
          prepSeconds: 25,
          responseSeconds: 120,
          questionText: 'Walk me through a time you built or overhauled an SOP, QA framework, or operational workflow from scratch to improve efficiency or reduce errors at scale.',
          avatarVideoUrl: ''
        },
        {
          id: 'mgr_q4',
          sortOrder: 4,
          filename: 'mgr_q4.mp4',
          topic: 'Managing Leaders (TLs/Sups)',
          prepSeconds: 20,
          responseSeconds: 120,
          questionText: 'How do you develop and hold your Supervisors or Team Leads accountable? Share a specific example of how you addressed a leadership gap on your bench.',
          avatarVideoUrl: ''
        },
        {
          id: 'mgr_q5',
          sortOrder: 5,
          filename: 'mgr_q5.mp4',
          topic: 'Data, Forecasting & Tech Stack',
          prepSeconds: 20,
          responseSeconds: 120,
          questionText: 'How do you use spreadsheets, CRM/BI dashboards, or automation tools to forecast staffing, monitor SLAs, and deliver EOD or weekly performance reviews to clients and executives?',
          avatarVideoUrl: ''
        },
        {
          id: 'mgr_q6',
          sortOrder: 6,
          filename: 'mgr_q6.mp4',
          topic: 'Strategic Value & First 90 Days',
          prepSeconds: 20,
          responseSeconds: 120,
          questionText: 'What strengths set you apart as an Operations Manager, and what would your top priorities be in your first 30 to 90 days managing a growing remote account?',
          avatarVideoUrl: ''
        },
        {
          id: 'mgr_q7',
          sortOrder: 7,
          filename: 'mgr_q7.mp4',
          topic: 'Compensation & Start Date',
          prepSeconds: 15,
          responseSeconds: 60,
          questionText: 'Finally, what is your target compensation package for this Manager role, and when would you be available to start?',
          avatarVideoUrl: ''
        }
      ]
    }
  ];

  function cloneDefaults() {
    return JSON.parse(JSON.stringify(DEFAULT_TEMPLATES));
  }

  function inferLevelFromRole(roleTitle) {
    var txt = String(roleTitle || '').toLowerCase();
    if (/\b(manager|director|head of|vp)\b/.test(txt)) return 'manager';
    if (/\b(supervisor|team lead|tl|lead)\b/.test(txt)) return 'supervisor';
    return 'agent';
  }

  function levelLabel(level) {
    var lv = String(level || 'agent').toLowerCase();
    if (lv === 'manager') return 'Manager';
    if (lv === 'supervisor') return 'Supervisor';
    return 'Agent';
  }

  Solari.AiInterviewSeeds = {
    SHARED_CLIPS: SHARED_CLIPS,
    DEFAULT_TEMPLATES: DEFAULT_TEMPLATES,
    cloneDefaults: cloneDefaults,
    inferLevelFromRole: inferLevelFromRole,
    levelLabel: levelLabel
  };
})(window);
