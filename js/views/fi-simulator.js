(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var ONBOARDING_STORAGE_KEY = 'solari_fi02_onboarding_v13';
  var VALID_TABS = ['workspace', 'dashboard', 'onboarding', 'sop', 'results'];

  function getData() {
    return Solari.Fi02Data || { SOP_V13: {}, CITY_GUIDES: [], CONTRACTOR_GUIDES: [], SCENARIOS: [] };
  }

  function getEngine() {
    return Solari.Fi02Engine;
  }

  function getScenarios() {
    return getData().SCENARIOS || [];
  }

  function loadOnboardingState() {
    try {
      var raw = global.localStorage ? global.localStorage.getItem(ONBOARDING_STORAGE_KEY) : null;
      var parsed = raw ? JSON.parse(raw) : {};
      return {
        checked: parsed.checked || {},
        quizAnswers: parsed.quizAnswers || {},
        quizSubmitted: Boolean(parsed.quizSubmitted)
      };
    } catch (e) {
      return { checked: {}, quizAnswers: {}, quizSubmitted: false };
    }
  }

  function saveOnboardingState(st) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(st));
      }
    } catch (e) {}
  }

  var uiState = {
    activeTab: 'workspace',
    mode: 'guided',
    selectedId: '',
    sessions: {},
    searchQuery: '',
    airtableTab: 'city',
    airtableFilter: '',
    scriptTab: 'opening',
    botMessages: {},
    sopSearch: '',
    lastResult: null,
    onboarding: loadOnboardingState()
  };

  function getSelectedScenario() {
    var list = getScenarios();
    if (!list.length) return null;
    if (!uiState.selectedId) uiState.selectedId = list[0].id;
    return list.find(function (s) { return s.id === uiState.selectedId; }) || list[0];
  }

  function getSession(scenId) {
    var list = getScenarios();
    var scen = list.find(function (s) { return s.id === scenId; }) || getSelectedScenario();
    if (!scen) return {};
    if (!uiState.sessions[scen.id]) {
      uiState.sessions[scen.id] = getEngine().createInitialSession(scen);
    }
    return uiState.sessions[scen.id];
  }

  function nextSeq(sess) {
    sess.actionSeq = (Number(sess.actionSeq) || 0) + 1;
    return sess.actionSeq;
  }

  function recordCloseoutEdit(sess) {
    var seq = nextSeq(sess);
    if (!sess.firstEditSeq) sess.firstEditSeq = seq;
    sess.lastEditSeq = seq;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatChannelLabel(ch) {
    var map = {
      portal: 'Portal',
      email: 'Email',
      voicemail: 'Voicemail',
      requestForm: 'Request Form',
      automatedPhone: 'Automated Phone (IVR)',
      liveRep: 'Live Rep',
      textLine: 'Textline / HCD Direct',
      hold: 'Hold / Duplicate Queue',
      reassign: 'Specialist Reassignment'
    };
    return map[ch] || ch || 'Portal';
  }

  function getSuggestedScript(scen, tabId) {
    if (!scen) return '';
    var job = scen.job || {};
    var cg = scen.cityGuide || {};
    var activeEmp = (Solari.Store && Solari.Store.getActiveEmployee) ? Solari.Store.getActiveEmployee() : { name: 'Scheduler' };
    var firstName = activeEmp.firstName || String(activeEmp.name || 'Scheduler').split(' ')[0];
    var isHcd = Boolean(job.isMobileHome);
    var opener = isHcd
      ? ('Call/Text HCD directly on behalf of ' + job.contractor + ' — NEVER say "iPermit". Ask homeowner for THREE available dates and confirm physical Original Permit (OG) on hand ($230 failed fee).')
      : ('"Hi, thank you for calling iPermit. My name is ' + firstName + '. How can I help you today?" (Callback: 855-742-8171)');

    var scripts = {
      opening:
        '1. Greeting (' + (isHcd ? 'Mobile Home Contractor-Behalf Rule R09' : 'Standard FI02 Opening Sec 10') + '):\n' +
        opener + '\n\n' +
        'Confirm Jotform Match: ' + job.homeowner.name + ' · ' + job.homeowner.phone + ' · ' + job.address + ' (Job #' + job.jobNumber + ' / Permit #' + job.permitNumber + ').',
      ladder:
        '2. Mandatory 4 Probing Questions (Rule R13 — Never Assume):\n' +
        '• Permit Docs: "Can you confirm the ' + job.permitType + ' permit documents' + (job.hers && job.hers.required ? ' and HERS report' : '') + ' are onsite and ready?"\n' +
        '• Ladder: "Is an attic/roof ladder needed, and who is providing it?"\n' +
        '• Access/Pets: "Are there any gate codes, locked side yards, or pets to note?"\n' +
        '• Desired Date: "What is your preferred inspection date' + (isHcd ? ' (please share THREE options)' : ' and backup date') + '?"',
      booking:
        '3. Routing & Channel Plan (' + scen.code + ' · ' + job.city + '):\n' +
        '• Recommended Outcome: ' + scen.expectedOutcome + (scen.expectedAssignee ? (' -> ' + scen.expectedAssignee) : '') + '\n' +
        '• Approved Channel: ' + formatChannelLabel(scen.expectedChannel || cg.channel) + '\n' +
        '• City Guide: ' + (cg.timeframeInstructions || '') + ' ' + (cg.notes || '') + '\n' +
        '• Disclaimer (R22/R25): Requested dates/time frames are NOT guaranteed. Never quote the internal 4–6 week mailing estimate!',
      notes:
        '4. Bottom-Up Close-Out Standard (Sec 9 · R18–R22):\n' +
        'Proof FIRST: `' + job.jobNumber + ' Final Inspection - ' + formatChannelLabel(scen.expectedChannel || cg.channel) + '`\n' +
        'Call Log (strict 3 items): Source=' + job.contractor + ' | Details=' + job.inspectionType + ' | Channel=' + formatChannelLabel(scen.expectedChannel || cg.channel) + '\n' +
        'Status: PENDING -> ' + (scen.expectedOutcome === 'DUPLICATE_REQUEST' ? 'NEEDS_ATTENTION' : (scen.expectedOutcome === 'HOLD' ? 'ON_HOLD' : 'FINAL_SCHEDULED')) + '\n' +
        'External Note Checklist (6 items) -> Assign to Yourself -> Send Homeowner Confirmation LAST.'
    };
    return scripts[tabId || uiState.scriptTab] || scripts.opening;
  }

  function generateAiBotReply(scen, question) {
    if (!scen) return '';
    var q = String(question || '').toLowerCase();
    var sess = getSession(scen.id);
    var p = sess.probesAsked || {};
    var missingProbes = ['docs', 'ladder', 'access', 'dates'].filter(function (k) { return !p[k]; });

    if (q.indexOf('order') !== -1 || q.indexOf('bottom') !== -1 || q.indexOf('close') !== -1) {
      return 'Follow strict Bottom-Up Close-Out (SOP Sec 9):\n' +
        getData().SOP_V13.closeoutChecklist.join('\n') +
        '\nNever quote the 4–6 week mailing estimate (R25).';
    }
    if (q.indexOf('rule') !== -1 || q.indexOf('city') !== -1 || q.indexOf('contractor') !== -1 || q.indexOf('hold') !== -1 || q.indexOf('escalat') !== -1) {
      return scen.code + ' Rules (' + scen.job.city + ' · ' + scen.job.contractor + '):\n' +
        '• Outcome: ' + scen.expectedOutcome + (scen.expectedAssignee ? (' -> ' + scen.expectedAssignee) : '') + '\n' +
        '• City Guide: ' + (scen.cityGuide.notes || scen.cityGuide.timeframeInstructions) + '\n' +
        '• Contractor Guide: ' + scen.contractorGuide.rule;
    }
    if (q.indexOf('ladder') !== -1 || q.indexOf('access') !== -1) {
      return 'Ladder & Access Check (' + scen.job.contractor + '):\n' +
        '• Ladder Provider: ' + scen.job.ladderProvider + (scen.job.ladderProvider === 'ipermit' ? ' (MUST email Robert Magana first — offer ZERO dates until confirmed!)' : '') + '\n' +
        '• Gate Code: ' + (scen.job.gateCode || 'None') + '\n' +
        '• City Ladder Rule: ' + (scen.cityGuide.ladderRule || 'Standard');
    }
    if (q.indexOf('script') !== -1 || q.indexOf('line') !== -1 || q.indexOf('say') !== -1 || q.indexOf('next') !== -1) {
      var tip = missingProbes.length ? ('Remaining probing questions: ' + missingProbes.join(', ') + '.\n\n') : '';
      return tip + getSuggestedScript(scen, missingProbes.length ? 'ladder' : 'booking');
    }
    var flow = getEngine().getFlowStage(scen, sess);
    var curStage = flow.stages.find(function (st) { return st.current; });
    return 'FI02 AI Coach for ' + scen.code + ':\n' +
      '• Current Flow Stage: ' + (curStage ? curStage.label : 'Ready to Grade') + '\n' +
      '• Probes Left: ' + (missingProbes.length ? missingProbes.join(', ') : 'All 4 asked ✓') + '\n' +
      '• Key Coaching: ' + (scen.coaching && scen.coaching[0] ? scen.coaching[0] : scen.cityGuide.timeframeInstructions);
  }

  function askAiBot(question) {
    var q = String(question || '').trim();
    if (!q) return null;
    var scen = getSelectedScenario();
    if (!scen) return '';
    uiState.botMessages[scen.id] = uiState.botMessages[scen.id] || [
      { role: 'bot', text: 'Hi! I\'m your FI02 AI Coach for ' + scen.code + ' (' + scen.job.city + '). Ask about Bottom-Up close-out order, city rules, or next steps.' }
    ];
    uiState.botMessages[scen.id].push({ role: 'user', text: q });
    var reply = generateAiBotReply(scen, q);
    uiState.botMessages[scen.id].push({ role: 'bot', text: reply });
    return reply;
  }

  function statusBoxHtml(label, val) {
    var lower = String(val || '').toLowerCase();
    var cls = (lower.indexOf('incomplete') !== -1 || lower.indexOf('red') !== -1 || lower.indexOf('expired') !== -1 || lower.indexOf('blocked') !== -1)
      ? 'cal-red'
      : (lower.indexOf('pending') !== -1 || lower.indexOf('lost') !== -1 || lower.indexOf('amber') !== -1 ? 'cal-orange' : 'cal-green');
    return '<div class="' + cls + '" style="padding:8px 10px; border-radius:8px; border:1px solid var(--border); font-size:11.5px;">' +
      '<div style="font-size:10px; text-transform:uppercase; font-weight:700; opacity:0.8;">' + esc(label) + '</div>' +
      '<div style="font-weight:700; margin-top:2px;">' + esc(val) + '</div>' +
    '</div>';
  }

  function renderOnboardingTab() {
    var sop = getData().SOP_V13;
    var onb = uiState.onboarding;
    var stepsDone = (sop.onboardingSteps || []).filter(function (s) { return onb.checked[s.id]; }).length;
    var quiz = sop.onboardingQuiz || [];
    var quizScore = quiz.reduce(function (cnt, q) {
      return cnt + (Number(onb.quizAnswers[q.id]) === q.correctIndex ? 1 : 0);
    }, 0);

    return '' +
      '<div class="grid-2" style="gap:16px;">' +
        '<div class="card">' +
          '<div class="card-header">' +
            '<h3 class="card-title">Section 3 · New Scheduler Onboarding Checklist</h3>' +
            '<span class="status-pill ' + (stepsDone === quiz.length + 2 ? 'status-in' : 'status-billable') + ' tabular">' + stepsDone + ' / ' + (sop.onboardingSteps || []).length + ' Ready</span>' +
          '</div>' +
          '<div class="fi2-note-bar" style="margin-bottom:10px;"><strong>Schedule:</strong> ' + esc(sop.scheduleSummary) + '</div>' +
          '<div style="display:flex; flex-direction:column; gap:8px;">' +
            (sop.onboardingSteps || []).map(function (st) {
              var ck = Boolean(onb.checked[st.id]);
              return '<label class="checkbox-pill" style="justify-content:flex-start; padding:9px 11px; border:1px solid var(--border); border-radius:8px; background:' + (ck ? 'var(--emerald-soft)' : 'var(--surface-subtle)') + ';">' +
                '<input type="checkbox" data-fi2-onb-step="' + esc(st.id) + '"' + (ck ? ' checked' : '') + ' />' +
                '<span style="font-size:12.5px; font-weight:' + (ck ? '700' : '500') + ';">' + esc(st.title) + '</span>' +
              '</label>';
            }).join('') +
          '</div>' +
          '<div style="margin-top:14px;">' +
            '<div class="field-label" style="margin-bottom:6px;">Login &amp; MFA Troubleshooting Reference</div>' +
            '<div class="table-wrap"><table><thead><tr><th>Symptom</th><th>Fix</th></tr></thead><tbody>' +
              (sop.onboardingTroubleshooting || []).map(function (t) {
                return '<tr><td><strong>' + esc(t.symptom) + '</strong></td><td>' + esc(t.fix) + '</td></tr>';
              }).join('') +
            '</tbody></table></div>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header">' +
            '<h3 class="card-title">Interactive Troubleshooting Readiness Quiz</h3>' +
            (onb.quizSubmitted ? '<span class="status-pill ' + (quizScore === quiz.length ? 'status-in' : 'status-break') + ' tabular">' + quizScore + ' / ' + quiz.length + ' Correct</span>' : '') +
          '</div>' +
          '<div style="display:flex; flex-direction:column; gap:12px;">' +
            quiz.map(function (q, qi) {
              var picked = onb.quizAnswers[q.id];
              return '<div style="padding:10px 12px; border:1px solid var(--border); border-radius:8px; background:var(--surface-subtle);">' +
                '<div style="font-size:12.5px; font-weight:700; margin-bottom:6px;">Q' + (qi + 1) + '. ' + esc(q.question) + '</div>' +
                '<div style="display:flex; flex-direction:column; gap:5px;">' +
                  q.options.map(function (opt, oi) {
                    var isPicked = Number(picked) === oi;
                    var isCorrect = onb.quizSubmitted && oi === q.correctIndex;
                    var isWrong = onb.quizSubmitted && isPicked && oi !== q.correctIndex;
                    return '<label style="display:flex; align-items:center; gap:8px; font-size:12px; padding:5px 8px; border-radius:6px; cursor:pointer; background:' +
                      (isCorrect ? 'var(--emerald-soft)' : (isWrong ? 'rgba(239,68,68,0.12)' : 'transparent')) + ';">' +
                      '<input type="radio" name="fi2-quiz-' + esc(q.id) + '" data-fi2-quiz-id="' + esc(q.id) + '" value="' + oi + '"' + (isPicked ? ' checked' : '') + ' />' +
                      '<span>' + esc(opt) + (isCorrect ? ' ✓' : (isWrong ? ' ✗' : '')) + '</span>' +
                    '</label>';
                  }).join('') +
                '</div>' +
              '</div>';
            }).join('') +
          '</div>' +
          '<div class="modal-actions" style="justify-content:flex-end; margin-top:12px;">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="fi2-onb-reset">Reset Checklist</button>' +
            '<button type="button" class="btn btn-primary btn-sm" data-action="fi2-onb-grade-quiz">Check Quiz Answers</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderSopTab() {
    var sop = getData().SOP_V13;
    var q = String(uiState.sopSearch || '').trim().toLowerCase();
    function matchQ(txt) {
      return !q || String(txt || '').toLowerCase().indexOf(q) !== -1;
    }

    return '' +
      '<div class="card" style="margin-bottom:14px;">' +
        '<div class="card-header">' +
          '<h3 class="card-title">FI02 – Final Inspections &amp; Team Onboarding (Polished SOP v' + esc(sop.version) + ')</h3>' +
          '<input id="fi2-sop-search" data-fi2-global="sopSearch" class="input" style="max-width:260px;" type="search" placeholder="Filter SOP rules, emails, cities..." value="' + esc(uiState.sopSearch) + '" />' +
        '</div>' +
        '<div class="fi2-flow-diagram">' +
          '<div class="field-label" style="margin-bottom:6px;">B10 Master Process Flow (State Machine)</div>' +
          '<div class="fi2-flow-pills">' +
            ['Start -> Find Job', 'Review Record', 'Visual Audit', 'Airtable Guides', 'Readiness Gate (Hold if Red/OG/Ladder)', 'Special Case Gate', 'Schedule City', 'Confirm', 'Upload Proof First', 'Update iPermit Pro', 'Assign Job', 'Text Confirmation Last'].map(function (n, idx) {
              return '<span class="fi2-flow-chip">' + (idx + 1) + '. ' + esc(n) + '</span>';
            }).join('<span class="fi2-flow-arrow">→</span>') +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="grid-2" style="gap:14px;">' +
        '<div class="card">' +
          '<div class="card-header"><h3 class="card-title">Sec 1 &amp; 2 · Roles, Contacts &amp; Tools</h3></div>' +
          '<div class="table-wrap"><table><thead><tr><th>Function</th><th>Contact</th></tr></thead><tbody>' +
            (sop.rolesAndContacts || []).filter(function (r) { return matchQ(r.fn + ' ' + r.contact); }).map(function (r) {
              return '<tr><td><strong>' + esc(r.fn) + '</strong></td><td><code>' + esc(r.contact) + '</code></td></tr>';
            }).join('') +
          '</tbody></table></div>' +
          '<div class="field-label" style="margin:12px 0 6px;">Sec 4 · Inspection Types &amp; HERS Exemptions</div>' +
          (sop.inspectionTypes || []).filter(function (t) { return matchQ(t.trade + ' ' + t.scope + ' ' + t.rules); }).map(function (t) {
            return '<div style="padding:7px 9px; border:1px solid var(--border); border-radius:7px; margin-bottom:6px; font-size:12px;">' +
              '<strong>' + esc(t.trade) + '</strong> (' + esc(t.scope) + ')<div style="color:var(--text-secondary); margin-top:2px;">' + esc(t.rules) + '</div></div>';
          }).join('') +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header"><h3 class="card-title">Sec 5 · 13-Step Scheduling Workflow</h3></div>' +
          '<div style="display:flex; flex-direction:column; gap:5px; font-size:12px;">' +
            (sop.masterSequence || []).filter(function (m) { return matchQ(m.name + ' ' + m.detail); }).map(function (m) {
              return '<div style="padding:6px 9px; border:1px solid var(--border); border-radius:7px;"><strong>' + m.step + '. ' + esc(m.name) + ':</strong> ' + esc(m.detail) + '</div>';
            }).join('') +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card" style="margin-top:14px;">' +
        '<div class="card-header"><h3 class="card-title">Sec 7 · Special Cases &amp; Reassignment Routing Table</h3></div>' +
        '<div class="table-wrap"><table><thead><tr><th>Situation</th><th>Required Action</th><th>Owner</th></tr></thead><tbody>' +
          (sop.specialCases || []).filter(function (c) { return matchQ(c.situation + ' ' + c.action + ' ' + c.owner); }).map(function (c) {
            return '<tr><td><strong>' + esc(c.situation) + '</strong></td><td>' + esc(c.action) + '</td><td><strong>' + esc(c.owner) + '</strong></td></tr>';
          }).join('') +
        '</tbody></table></div>' +
        '<div class="fi2-warn-bar" style="margin-top:10px;"><strong>Sec 7.3 Mailing Rule:</strong> ' + esc(sop.mailingInternalRule) + '</div>' +
      '</div>' +

      '<div class="grid-2" style="gap:14px; margin-top:14px;">' +
        '<div class="card">' +
          '<div class="card-header"><h3 class="card-title">Sec 8 &amp; 9 · Channels &amp; Close-Out Standard</h3></div>' +
          '<ul style="margin:0; padding-left:18px; font-size:12px; line-height:1.55;">' +
            (sop.channels || []).map(function (c) { return '<li><strong>' + esc(c.channel) + ':</strong> ' + esc(c.rules) + '</li>'; }).join('') +
          '</ul>' +
          '<div class="field-label" style="margin:10px 0 4px;">Bottom-Up Close-Out Order</div>' +
          '<ul style="margin:0; padding-left:18px; font-size:12px; line-height:1.5;">' +
            (sop.closeoutChecklist || []).map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') +
          '</ul>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header"><h3 class="card-title">Sec 10–12 · Etiquette, Troubleshooting &amp; Templates</h3></div>' +
          '<ul style="margin:0 0 8px; padding-left:18px; font-size:12px; line-height:1.5;">' +
            (sop.etiquetteRules || []).map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') +
          '</ul>' +
          '<ul style="margin:0 0 8px; padding-left:18px; font-size:12px; line-height:1.5; color:var(--text-secondary);">' +
            (sop.troubleshooting || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') +
          '</ul>' +
          '<pre style="margin:0; padding:8px 10px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:7px; font-size:11.5px; white-space:pre-wrap;">' + esc(sop.templates ? sop.templates.voicemailScript : '') + '</pre>' +
        '</div>' +
      '</div>';
  }

  function renderDashboardTab(state) {
    var list = getScenarios();
    var emp = Solari.Store.getActiveEmployee();
    var attempts = (state.simAttempts || []).filter(function (a) {
      return a.employeeId === emp.id || (Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp());
    });
    var bestByScen = {};
    attempts.forEach(function (a) {
      if (a.employeeId === emp.id) {
        if (!bestByScen[a.scenarioId] || a.score > bestByScen[a.scenarioId].score) {
          bestByScen[a.scenarioId] = a;
        }
      }
    });

    return '' +
      '<div class="card" style="margin-bottom:14px;">' +
        '<div class="card-header">' +
          '<h3 class="card-title">B7 · All 10 Starter Training Scenarios (Fictional Data)</h3>' +
          '<span class="status-pill status-billable tabular">Pass threshold: 80%+ &amp; 0 Critical Violations</span>' +
        '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>Code</th><th>Scenario</th><th>City / Channel</th><th>Difficulty</th><th>Outcome</th><th>Your Best</th><th>Action</th></tr></thead><tbody>' +
          list.map(function (sc) {
            var b = bestByScen[sc.id];
            return '<tr>' +
              '<td><strong>' + esc(sc.code) + '</strong></td>' +
              '<td><div><strong>' + esc(sc.title) + '</strong></div><div style="font-size:11.5px; color:var(--text-muted);">' + esc(sc.job.contractor) + ' · ' + esc(sc.job.inspectionType) + '</div></td>' +
              '<td>' + esc(sc.job.city) + '<div style="font-size:11px; color:var(--text-muted);">' + esc(formatChannelLabel(sc.expectedChannel)) + '</div></td>' +
              '<td><span class="status-pill status-out">L' + sc.difficulty + '</span></td>' +
              '<td><code>' + esc(sc.expectedOutcome) + '</code></td>' +
              '<td class="tabular">' + (b ? ('<span class="status-pill ' + (b.passed ? 'status-in' : 'status-break') + '">' + b.score + '%' + (b.criticalCount ? ' · CRIT' : '') + '</span>') : '—') + '</td>' +
              '<td><button type="button" class="btn btn-primary btn-xs" data-action="fi2-launch-scen" data-scen-id="' + esc(sc.id) + '">Launch</button></td>' +
            '</tr>';
          }).join('') +
        '</tbody></table></div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header">' +
          '<h3 class="card-title">Trainer Console · Simulation Scorecards (' + attempts.length + ')</h3>' +
          '<div style="display:flex; gap:8px;">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="fi2-export-csv">Export CSV</button>' +
            (Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp()
              ? '<button type="button" class="btn-ghost btn-sm danger-text" data-action="fi2-clear-attempts">Reset Attempts</button>'
              : '') +
          '</div>' +
        '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>Trainee</th><th>Scenario</th><th>Mode</th><th>Score</th><th>Critical Flags</th><th>Status</th><th>Completed</th></tr></thead><tbody>' +
          (attempts.slice(0, 25).map(function (a) {
            return '<tr>' +
              '<td><strong>' + esc(a.employeeName) + '</strong></td>' +
              '<td>' + esc(a.scenarioCode) + ' · ' + esc(a.scenarioTitle) + '</td>' +
              '<td>' + esc(String(a.mode || 'guided').toUpperCase()) + '</td>' +
              '<td class="tabular"><strong>' + a.score + '%</strong></td>' +
              '<td class="tabular">' + (a.criticalCount > 0 ? '<span class="status-pill status-out">' + a.criticalCount + ' CRITICAL</span>' : '0') + '</td>' +
              '<td><span class="status-pill ' + (a.passed ? 'status-in' : 'status-break') + '">' + (a.passed ? 'Passed' : 'Needs Coaching') + '</span></td>' +
              '<td class="tabular">' + esc(Solari.Time.formatTimeInZone(a.at, state.selectedTimezone, false)) + '</td>' +
            '</tr>';
          }).join('') || '<tr><td colspan="7" class="empty-state">No simulations graded yet. Complete any scenario in the Simulation Workspace!</td></tr>') +
        '</tbody></table></div>' +
      '</div>';
  }

  function renderResultsTab() {
    var scen = getSelectedScenario();
    var r = uiState.lastResult;
    if (!r && scen) {
      r = getEngine().evaluateSession(scen, getSession(scen.id), uiState.mode);
    }
    if (!r) {
      return '<div class="card"><p class="empty-state">Select a scenario and submit to view rule-by-rule feedback.</p></div>';
    }
    var scenMatch = getScenarios().find(function (s) { return s.id === r.scenarioId; }) || scen;

    return '' +
      '<div class="card" style="margin-bottom:14px; border:2px solid ' + (r.passed ? 'var(--emerald-border)' : 'var(--amber-border)') + '; background:' + (r.passed ? 'var(--emerald-soft)' : 'rgba(245, 158, 11, 0.08)') + ';">' +
        '<div class="card-header">' +
          '<div>' +
            '<h3 class="card-title">' + (r.passed ? '✅ Simulation Passed' : '⚠ Needs Coaching') + ' · ' + esc(r.scenarioCode) + ' (' + r.score + '%)</h3>' +
            '<div style="font-size:12px; color:var(--text-secondary);">Mode: ' + esc(String(r.mode || 'guided').toUpperCase()) + ' · Passed Rules: ' + r.passedCount + ' / ' + r.totalApplicable + ' · Critical Violations: ' + r.criticalCount + '</div>' +
          '</div>' +
          '<div style="display:flex; gap:8px;">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="fi2-reset-scen">Retry Scenario</button>' +
            '<button type="button" class="btn btn-primary btn-sm" data-action="fi2-tab" data-tab="workspace">Back to Workspace</button>' +
          '</div>' +
        '</div>' +
        (r.criticalCount > 0
          ? '<div class="fi2-crit-banner">Critical SOP Rule Violation (' + esc((r.criticalRules || []).join(', ')) + '): Scenario automatically flagged as <strong>Needs Coaching</strong> regardless of score (FI02 B6 rule).</div>'
          : '') +
      '</div>' +

      '<div class="grid-2" style="gap:14px;">' +
        '<div class="card">' +
          '<div class="card-header"><h3 class="card-title">B6 Rule Engine Review (R01–R27)</h3></div>' +
          '<div style="display:flex; flex-direction:column; gap:7px;">' +
            (r.ruleResults || []).map(function (rr) {
              return '<div style="padding:8px 10px; border-radius:8px; border:1px solid ' + (rr.ok ? 'var(--emerald-border)' : 'var(--rose-border)') + '; background:' + (rr.ok ? 'rgba(16,185,129,0.06)' : 'rgba(239,68,68,0.06)') + '; font-size:12px;">' +
                '<div style="display:flex; justify-content:space-between; gap:8px;">' +
                  '<strong>' + (rr.ok ? '✓ ' : '✗ ') + esc(rr.id) + ' · ' + esc(rr.label) + (rr.critical ? ' [CRITICAL]' : '') + '</strong>' +
                  '<span class="tabular" style="font-weight:700; color:' + (rr.deduction ? '#b91c1c' : '#065f46') + ';">' + (rr.deduction ? ('-' + rr.deduction + ' pts') : '+0') + '</span>' +
                '</div>' +
                '<div style="margin-top:3px; color:var(--text-secondary);">' + esc(rr.feedback) + '</div>' +
              '</div>';
            }).join('') +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header"><h3 class="card-title">Official FI02 v1.3 Debrief (' + esc(r.scenarioCode) + ')</h3></div>' +
          '<ul style="margin:0; padding-left:18px; font-size:12.5px; line-height:1.6;">' +
            ((scenMatch && scenMatch.coaching) || []).map(function (tip) { return '<li>' + esc(tip) + '</li>'; }).join('') +
          '</ul>' +
        '</div>' +
      '</div>';
  }

  function renderIvrKeypad(sess, scen) {
    var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
    return '' +
      '<div class="fi2-subbox">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">' +
          '<div><strong>Torrance Automated Phone Keypad (IVR)</strong><div style="font-size:11.5px; color:var(--text-muted);">Dial 310-618-5901 -> enter Permit # (' + esc(scen.job.permitNumber) + ') + # -> code 390</div></div>' +
          '<select class="select" style="max-width:170px;" data-fi2-field="ivrCallWindow">' +
            '<option value="morning"' + (sess.ivrCallWindow === 'morning' ? ' selected' : '') + '>AM Morning Call + Pre-2PM Reset Check</option>' +
            '<option value="late-only"' + (sess.ivrCallWindow === 'late-only' ? ' selected' : '') + '>Single Late Afternoon Call Only</option>' +
          '</select>' +
        '</div>' +
        '<div class="fi2-ivr-display">' + esc(sess.ivrDigitsEntered || 'Dial digits using keypad below...') + '</div>' +
        '<div class="fi2-ivr-grid">' +
          keys.map(function (k) {
            return '<button type="button" class="btn btn-secondary btn-sm fi2-ivr-key" data-action="fi2-ivr-key" data-digit="' + esc(k) + '">' + esc(k) + '</button>';
          }).join('') +
        '</div>' +
        '<div style="display:flex; gap:6px; margin-top:8px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="fi2-ivr-fill-permit">Auto-Enter Permit # + #</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="fi2-ivr-clear">Clear</button>' +
          '<button type="button" class="btn btn-primary btn-xs" data-action="fi2-channel-submit">Submit IVR Booking</button>' +
        '</div>' +
      '</div>';
  }

  function renderChannelSimulator(scen, sess) {
    var ch = sess.channelUsed || 'portal';
    var tabs = [
      { id: 'portal', label: 'Portal' },
      { id: 'email', label: 'Email' },
      { id: 'voicemail', label: 'Voicemail' },
      { id: 'requestForm', label: 'Request Form' },
      { id: 'automatedPhone', label: 'IVR Keypad' },
      { id: 'textLine', label: 'HCD / Textline' }
    ];

    var bodyHtml = '';
    if (ch === 'portal') {
      bodyHtml = '<div class="fi2-subbox">' +
        '<div style="font-size:12px; margin-bottom:8px;">Submit directly through city portal (<code>' + esc(scen.cityGuide.portalUrl || 'https://portal.city.example.com') + '</code>) for instant confirmation.</div>' +
        '<div class="grid-2">' +
          '<input class="input" type="text" data-fi2-field="confirmationNumber" placeholder="Portal Confirmation # (e.g. CONF-' + esc(scen.job.jobNumber.slice(-4)) + ')" value="' + esc(sess.confirmationNumber) + '" />' +
          '<input class="input" type="date" data-fi2-field="scheduledStartDate" value="' + esc(sess.scheduledStartDate) + '" />' +
        '</div>' +
        '<div style="display:flex; gap:8px; margin-top:8px;">' +
          '<button type="button" class="btn btn-primary btn-xs" data-action="fi2-channel-submit">Submit &amp; Capture Instant Confirmation</button>' +
          (sess.channelConfirmed ? '<span class="status-pill status-in">✓ Confirmed</span>' : '') +
        '</div>' +
      '</div>';
    } else if (ch === 'email') {
      bodyHtml = '<div class="fi2-subbox">' +
        '<div style="font-size:12px; margin-bottom:8px;">Rule R17: Email requests are <strong>NOT scheduled</strong> until the city replies with confirmation!</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="fi2-channel-submit">1. Send City Email Request</button>' +
          '<button type="button" class="btn btn-primary btn-xs" data-action="fi2-channel-confirm"' + (sess.channelSubmitted ? '' : ' disabled') + '>2. Receive Simulated City Confirmation</button>' +
          (sess.channelConfirmed ? '<span class="status-pill status-in">✓ City Reply Received</span>' : '<span class="status-pill status-break">Awaiting City Reply</span>') +
        '</div>' +
      '</div>';
    } else if (ch === 'voicemail') {
      bodyHtml = '<div class="fi2-subbox">' +
        '<div style="font-size:12px; margin-bottom:6px;">Rule R15: Schedule &gt;=24h ahead, include gate code (<code>' + esc(scen.job.gateCode) + '</code>), and repeat BOTH Permit # (<code>' + esc(scen.job.permitNumber) + '</code>) and Address TWICE.</div>' +
        '<div style="display:flex; gap:8px; margin-bottom:6px; align-items:center;">' +
          '<label class="form-label" style="margin:0;">Hours Ahead:</label>' +
          '<input class="input" style="max-width:90px;" type="number" data-fi2-field="voicemailHoursAhead" value="' + esc(sess.voicemailHoursAhead) + '" />' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="fi2-insert-vm-template">Load FI02 Voicemail Script</button>' +
        '</div>' +
        '<textarea class="textarea" rows="3" data-fi2-field="voicemailScript" placeholder="Record/type voicemail script...">' + esc(sess.voicemailScript) + '</textarea>' +
        '<div style="margin-top:8px; display:flex; gap:8px; align-items:center;">' +
          '<button type="button" class="btn btn-primary btn-xs" data-action="fi2-channel-submit">Leave Voicemail &amp; Save RingCentral Log</button>' +
          (sess.channelSubmitted ? '<span class="status-pill status-in">✓ Voicemail Logged</span>' : '') +
        '</div>' +
      '</div>';
    } else if (ch === 'requestForm') {
      bodyHtml = '<div class="fi2-subbox">' +
        '<div style="font-size:12px; margin-bottom:8px;">Rule R16: Check portal for outstanding fees first and keep date within 7-day advance limit.</div>' +
        '<label class="checkbox-pill"><input type="checkbox" data-fi2-field="requestFormFeesChecked"' + (sess.requestFormFeesChecked ? ' checked' : '') + ' /><span>Verified zero outstanding permit fees in portal</span></label>' +
        '<div style="display:flex; gap:8px; align-items:center; margin-top:8px;">' +
          '<label class="form-label" style="margin:0;">Days Ahead (max 7):</label>' +
          '<input class="input" style="max-width:90px;" type="number" data-fi2-field="requestFormDaysAhead" value="' + esc(sess.requestFormDaysAhead) + '" />' +
          '<button type="button" class="btn btn-primary btn-xs" data-action="fi2-channel-submit">Submit City Request Form</button>' +
        '</div>' +
      '</div>';
    } else if (ch === 'automatedPhone') {
      bodyHtml = renderIvrKeypad(sess, scen);
    } else {
      bodyHtml = '<div class="fi2-subbox">' +
        '<div style="font-size:12px; margin-bottom:8px;">Direct Inspector / Textline / Live Rep Channel (' + esc(scen.cityGuide.phone || 'Direct Line') + '). Remember Rule R09 for HCD mobile homes: NEVER say "iPermit"!</div>' +
        '<button type="button" class="btn btn-primary btn-xs" data-action="fi2-channel-submit">Log Inspector Text / Live Confirmation</button>' +
        (sess.channelConfirmed ? ' <span class="status-pill status-in">✓ Inspector Confirmed</span>' : '') +
      '</div>';
    }

    return '' +
      '<div class="am-tabs" style="margin-bottom:8px;">' +
        tabs.map(function (t) {
          return '<button type="button" class="am-tab' + (ch === t.id ? ' active' : '') + '" data-action="fi2-select-channel" data-channel="' + esc(t.id) + '">' + esc(t.label) + '</button>';
        }).join('') +
      '</div>' +
      bodyHtml;
  }

  function renderWorkspaceTab(state) {
    var scenarios = getScenarios();
    var scen = getSelectedScenario();
    if (!scen) return '<div class="card">No FI02 scenarios loaded.</div>';
    var sess = getSession(scen.id);
    var emp = Solari.Store.getActiveEmployee();
    var flow = getEngine().getFlowStage(scen, sess);
    var job = scen.job;
    var activeJobView = (sess.outOfStateMode && job.outOfStateCompare) ? Object.assign({}, job, job.outOfStateCompare) : job;
    var cg = sess.outOfStateMode && job.outOfStateCompare
      ? (getData().CITY_GUIDES.find(function (c) { return c.city === job.outOfStateCompare.city; }) || scen.cityGuide)
      : scen.cityGuide;

    var attempts = (state.simAttempts || []).filter(function (a) { return a.employeeId === emp.id; });
    var bestByScen = {};
    attempts.forEach(function (a) {
      if (!bestByScen[a.scenarioId] || a.score > bestByScen[a.scenarioId].score) {
        bestByScen[a.scenarioId] = a;
      }
    });

    var filteredScens = scenarios.filter(function (s) {
      var q = String(uiState.searchQuery || '').trim().toLowerCase();
      if (!q) return true;
      return (s.code + ' ' + s.title + ' ' + s.job.jobNumber + ' ' + s.job.address + ' ' + s.job.city).toLowerCase().indexOf(q) !== -1;
    });

    var cgList = uiState.airtableTab === 'city' ? getData().CITY_GUIDES : getData().CONTRACTOR_GUIDES;
    var cgFiltered = cgList.filter(function (item) {
      var af = String(uiState.airtableFilter || '').trim().toLowerCase();
      if (!af) return true;
      return JSON.stringify(item).toLowerCase().indexOf(af) !== -1;
    });

    var probeItems = [
      { key: 'docs', label: '1. Permit Docs Ready?' },
      { key: 'ladder', label: '2. Ladder Needed / Provider?' },
      { key: 'access', label: '3. Gate Code / Pets?' },
      { key: 'dates', label: '4. Preferred + Backup Dates?' }
    ];

    var extChecklistDefs = [
      { key: 'jobSource', label: '(a) Job source noted' },
      { key: 'schedulingDetails', label: '(b) Scheduling channel & date/conf #' },
      { key: 'permitStatus', label: '(c) Permit & HERS/OG status' },
      { key: 'ladderNeeds', label: '(d) Ladder needs / provider' },
      { key: 'gateCode', label: '(e) Gate code / pet instructions' },
      { key: 'textConfirmation', label: '(f) Homeowner text confirmation noted' }
    ];

    var guidedHtml = uiState.mode === 'guided'
      ? '<div class="grid-2" style="gap:12px;">' +
          '<div class="card" id="fi-suggested-script" style="display:flex; flex-direction:column; gap:8px;">' +
            '<div class="card-header" style="margin-bottom:2px;">' +
              '<h3 class="card-title">📝 Suggested Agent Script</h3>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="fi2-copy-script">Copy Script</button>' +
            '</div>' +
            '<div class="am-tabs" style="margin-bottom:0;">' +
              [
                { id: 'opening', label: 'Opening' },
                { id: 'ladder', label: '4 Probes' },
                { id: 'booking', label: 'Routing' },
                { id: 'notes', label: 'Close-Out' }
              ].map(function (t) {
                return '<button type="button" class="am-tab' + (uiState.scriptTab === t.id ? ' active' : '') + '" data-action="fi2-script-tab" data-tab="' + t.id + '">' + t.label + '</button>';
              }).join('') +
            '</div>' +
            '<pre id="fi-script-body" style="margin:0; padding:9px 11px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; font-family:inherit; font-size:11.5px; white-space:pre-wrap; line-height:1.45; max-height:185px; overflow-y:auto;">' + esc(getSuggestedScript(scen, uiState.scriptTab)) + '</pre>' +
          '</div>' +

          '<div class="card" id="fi-ai-bot-panel" style="display:flex; flex-direction:column; gap:8px;">' +
            '<div class="card-header" style="margin-bottom:2px;">' +
              '<h3 class="card-title">🤖 FI02 AI Coach Bot</h3>' +
              '<button type="button" class="btn-ghost btn-xs" data-action="fi2-bot-clear">Clear</button>' +
            '</div>' +
            '<div style="display:flex; flex-wrap:wrap; gap:4px;">' +
              ['Suggest next line', 'Check city & contractor rules', 'Explain Bottom-Up order', 'Ladder & access rules'].map(function (pr) {
                return '<button type="button" class="btn btn-secondary btn-xs" data-action="fi2-bot-quick" data-prompt="' + esc(pr) + '">' + esc(pr) + '</button>';
              }).join('') +
            '</div>' +
            '<div id="fi-bot-thread" style="display:flex; flex-direction:column; gap:5px; max-height:130px; overflow-y:auto; padding:7px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px;">' +
              (uiState.botMessages[scen.id] || [
                { role: 'bot', text: 'Guided Mode active for ' + scen.code + ' (' + job.city + '). Ask about rules, scripts, or close-out order.' }
              ]).map(function (m) {
                return '<div style="align-self:' + (m.role === 'user' ? 'flex-end' : 'flex-start') + '; max-width:92%; padding:5px 8px; border-radius:7px; font-size:11.5px; white-space:pre-line; background:' + (m.role === 'user' ? 'var(--primary-soft)' : '#fff') + '; border:1px solid var(--border);">' +
                  '<strong>' + (m.role === 'user' ? 'You' : 'Coach') + ':</strong> ' + esc(m.text) +
                '</div>';
              }).join('') +
            '</div>' +
            '<form id="form-fi2-bot" style="display:flex; gap:6px; margin-top:auto;">' +
              '<input id="fi-bot-input" class="input" type="text" placeholder="Ask FI02 AI Coach..." />' +
              '<button type="submit" class="btn btn-primary btn-xs">Ask</button>' +
            '</form>' +
          '</div>' +
        '</div>'
      : '<div class="fi2-warn-bar"><strong>Exam Mode Active:</strong> Script hints and AI Coach are hidden. Complete every workflow step and submit to score against Rules R01–R27.</div>';

    return '' +
      '<div class="chat-layout fi2-layout">' +
        '<aside class="card chat-sidebar" style="gap:12px;">' +
          '<div>' +
            '<div class="field-label" style="margin-bottom:5px;">10 Scenarios (Search Job # / Address)</div>' +
            '<input class="input" style="margin-bottom:6px;" type="search" data-fi2-global="searchQuery" placeholder="Filter # or city..." value="' + esc(uiState.searchQuery) + '" />' +
            '<div style="display:flex; flex-direction:column; gap:4px; max-height:290px; overflow-y:auto;">' +
              filteredScens.map(function (s) {
                var act = s.id === scen.id ? ' active' : '';
                var b = bestByScen[s.id];
                var pill = b
                  ? '<span class="status-pill ' + (b.passed ? 'status-in' : 'status-break') + '" style="font-size:10px; padding:1px 6px; margin-left:auto;">' + b.score + '%</span>'
                  : '<span class="status-pill status-out" style="font-size:10px; padding:1px 6px; margin-left:auto;">L' + s.difficulty + '</span>';
                return '<button type="button" class="chat-channel-btn' + act + '" data-action="fi2-select-scen" data-scen-id="' + esc(s.id) + '">' +
                  '<span style="display:flex; flex-direction:column; text-align:left; flex:1; min-width:0;">' +
                    '<strong style="font-size:11.5px;">' + esc(s.code) + '</strong>' +
                    '<span style="font-size:11px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">' + esc(s.title) + '</span>' +
                  '</span>' + pill +
                '</button>';
              }).join('') +
            '</div>' +
          '</div>' +

          '<div style="border-top:1px solid var(--border); padding-top:10px;">' +
            '<div class="field-label" style="margin-bottom:6px;">B10 Process Flow State Machine</div>' +
            '<div style="display:flex; flex-direction:column; gap:4px;">' +
              flow.stages.map(function (st) {
                return '<div class="fi2-step-item' + (st.done ? ' done' : (st.current ? ' current' : '')) + '">' +
                  '<span>' + (st.done ? '✓' : (st.current ? '▶' : '○')) + '</span>' +
                  '<span>' + esc(st.label) + '</span>' +
                '</div>';
              }).join('') +
            '</div>' +
          '</div>' +
        '</aside>' +

        '<section style="display:flex; flex-direction:column; gap:14px; min-width:0;">' +
          guidedHtml +

          '<div class="card">' +
            '<div class="card-header">' +
              '<div>' +
                '<h3 class="card-title">Screen 3 · Mock iPermit Pro · Job #' + esc(activeJobView.jobNumber) + '</h3>' +
                '<div style="font-size:12px; color:var(--text-muted);">Permit <strong>' + esc(activeJobView.permitNumber) + '</strong> · ' + esc(job.permitType) + ' · ' + esc(job.inspectionType) + '</div>' +
              '</div>' +
              '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' +
                (job.outOfStateCompare
                  ? '<button type="button" class="btn btn-secondary btn-xs" data-action="fi2-toggle-oos">' + (sess.outOfStateMode ? 'Switch to CA (San Jose)' : 'Test Out-of-State (Mesa, AZ)') + '</button>'
                  : '') +
                '<button type="button" class="btn ' + (sess.assignedTo ? 'btn-emerald' : 'btn-secondary') + ' btn-xs" data-action="fi2-assign-self">' + (sess.assignedTo ? ('✓ Assigned: ' + esc(sess.assignedTo)) : 'Assign Job to Me (R02)') + '</button>' +
              '</div>' +
            '</div>' +

            '<div class="grid-4" style="margin-bottom:10px;">' +
              statusBoxHtml('Permit Box', job.boxes.permit) +
              statusBoxHtml('HERS Box', job.boxes.hers) +
              statusBoxHtml('Inspection Box', job.boxes.inspection) +
              statusBoxHtml('Mailed / Docs', job.boxes.mailed) +
            '</div>' +

            '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">' +
              '<button type="button" class="btn ' + (sess.jotformVerified ? 'btn-emerald' : 'btn-secondary') + ' btn-xs" data-action="fi2-verify-jotform">' + (sess.jotformVerified ? '✓ Jotform Match Verified (R01)' : '1. Verify Jotform Name/Phone Match (R01)') + '</button>' +
              '<button type="button" class="btn ' + (sess.statusAudited ? 'btn-emerald' : 'btn-secondary') + ' btn-xs" data-action="fi2-audit-boxes">' + (sess.statusAudited ? '✓ 4 Status Boxes Audited (R03)' : '2. Audit Status Boxes (R03)') + '</button>' +
              '<button type="button" class="btn ' + (sess.notesOpened ? 'btn-emerald' : 'btn-secondary') + ' btn-xs" data-action="fi2-open-notes">' + (sess.notesOpened ? '✓ Historical Notes Opened (R05)' : '3. Open Internal/External Notes (R05)') + '</button>' +
            '</div>' +

            '<div class="grid-2" style="gap:10px;">' +
              '<div class="fi2-subbox">' +
                '<div class="field-label">Homeowner &amp; Jotform Comparison</div>' +
                '<div><strong>Homeowner:</strong> ' + esc(job.homeowner.name) + ' · ' + esc(job.homeowner.phone) + '</div>' +
                '<div><strong>Jotform Record:</strong> ' + esc(job.jotformMatch.name) + ' · ' + esc(job.jotformMatch.phone) + '</div>' +
                '<div><strong>Address:</strong> ' + esc(activeJobView.address) + '</div>' +
                '<div><strong>Contractor:</strong> ' + esc(activeJobView.contractor) + '</div>' +
                (sess.notesOpened
                  ? '<div style="margin-top:6px; padding:6px 8px; background:rgba(255,255,255,0.85); border-radius:6px; font-size:11.5px;"><strong>Historical Notes:</strong><br/>' +
                      esc(job.notes.internal.concat(job.notes.external).join(' | ')) +
                    '</div>'
                  : '<div style="margin-top:6px; font-size:11.5px; color:var(--text-muted);">Click "Open Internal/External Notes (R05)" above to inspect gate codes &amp; notes.</div>') +
              '</div>' +

              '<div class="fi2-subbox">' +
                '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:6px;">' +
                  '<div class="field-label" style="margin:0;">Screen 4 · Mock Airtable Codebook (R04)</div>' +
                  '<div class="am-tabs" style="margin:0;">' +
                    '<button type="button" class="am-tab' + (uiState.airtableTab === 'city' ? ' active' : '') + '" data-action="fi2-airtable-tab" data-tab="city">City Guide' + (sess.airtableCityOpened ? ' ✓' : '') + '</button>' +
                    '<button type="button" class="am-tab' + (uiState.airtableTab === 'contractor' ? ' active' : '') + '" data-action="fi2-airtable-tab" data-tab="contractor">Contractor' + (sess.airtableContractorOpened ? ' ✓' : '') + '</button>' +
                  '</div>' +
                '</div>' +
                (uiState.airtableTab === 'city'
                  ? '<div><strong>' + esc(cg.city) + '</strong> (' + esc(formatChannelLabel(cg.channel)) + ')<div style="font-size:11.5px; margin-top:4px;"><strong>Timeframe:</strong> ' + esc(cg.timeframeInstructions) + '</div><div style="font-size:11.5px; margin-top:4px;"><strong>Notes:</strong> ' + esc(cg.notes || cg.ladderRule) + '</div></div>'
                  : '<div><strong>' + esc(scen.contractorGuide.contractor) + '</strong><div style="font-size:11.5px; margin-top:4px;">' + esc(scen.contractorGuide.rule) + '</div></div>') +
                '<details style="margin-top:8px;"><summary style="font-size:11px; cursor:pointer; color:var(--primary);">Browse All Codebook Entries (' + cgFiltered.length + ')</summary>' +
                  '<input class="input" style="margin:5px 0;" type="search" data-fi2-global="airtableFilter" placeholder="Search city or contractor..." value="' + esc(uiState.airtableFilter) + '" />' +
                  '<div style="max-height:110px; overflow-y:auto; font-size:11px; display:flex; flex-direction:column; gap:4px;">' +
                    cgFiltered.map(function (it) {
                      return '<div style="padding:4px 6px; border:1px solid var(--border); border-radius:5px;"><strong>' + esc(it.city || it.contractor) + ':</strong> ' + esc(it.timeframeInstructions || it.rule) + '</div>';
                    }).join('') +
                  '</div>' +
                '</details>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div class="card">' +
            '<div class="card-header">' +
              '<h3 class="card-title">Screen 6 · Homeowner Call Simulator &amp; Etiquette (R09, R13, R27)</h3>' +
              '<span class="status-pill ' + ((scen.homeownerPersona && scen.homeownerPersona.tone) === 'irate' ? 'status-out' : 'status-billable') + '">Persona: ' + esc(String((scen.homeownerPersona && scen.homeownerPersona.tone) || 'friendly').toUpperCase()) + '</span>' +
            '</div>' +
            '<div style="font-size:12px; color:var(--text-secondary); margin-bottom:8px;">' + esc((scen.homeownerPersona && scen.homeownerPersona.greetingHint) || '') + '</div>' +
            '<div class="grid-2" style="gap:8px; margin-bottom:10px;">' +
              probeItems.map(function (pi) {
                var asked = Boolean(sess.probesAsked && sess.probesAsked[pi.key]);
                return '<div style="border:1px solid var(--border); border-radius:8px; padding:8px 10px; background:' + (asked ? 'var(--emerald-soft)' : 'var(--surface-subtle)') + ';">' +
                  '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">' +
                    '<strong style="font-size:12px;">' + esc(pi.label) + '</strong>' +
                    '<button type="button" class="btn ' + (asked ? 'btn-emerald' : 'btn-secondary') + ' btn-xs" data-action="fi2-probe" data-probe-key="' + esc(pi.key) + '">' + (asked ? '✓ Asked' : 'Ask') + '</button>' +
                  '</div>' +
                  (asked ? '<div style="margin-top:5px; font-size:11.5px; color:#065f46; background:rgba(255,255,255,0.8); padding:5px 7px; border-radius:5px;">' + esc((scen.homeownerPersona && scen.homeownerPersona.answers && scen.homeownerPersona.answers[pi.key]) || '') + '</div>' : '') +
                '</div>';
              }).join('') +
            '</div>' +
            '<div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">' +
              '<div style="display:flex; align-items:center; gap:6px;">' +
                '<label class="form-label" style="margin:0;">Caller Identity (R09):</label>' +
                '<select class="select" style="max-width:250px;" data-fi2-field="callerIdentity">' +
                  '<option value="ipermit"' + (sess.callerIdentity === 'ipermit' ? ' selected' : '') + '>Identify as iPermit ("Calling from iPermit")</option>' +
                  '<option value="contractor-behalf"' + (sess.callerIdentity === 'contractor-behalf' ? ' selected' : '') + '>On behalf of Contractor (NEVER say iPermit)</option>' +
                '</select>' +
              '</div>' +
              '<label class="checkbox-pill"><input type="checkbox" data-fi2-field="askedThreeDates"' + (sess.askedThreeDates ? ' checked' : '') + ' /><span>Asked for 3 possible dates (HCD)</span></label>' +
              '<label class="checkbox-pill"><input type="checkbox" data-fi2-field="remindedOgPermit"' + (sess.remindedOgPermit ? ' checked' : '') + ' /><span>Reminded OG permit onsite ($230 fee)</span></label>' +
              '<label class="checkbox-pill"><input type="checkbox" data-fi2-field="etiquette.askedHoldPermission"' + (sess.etiquette.askedHoldPermission ? ' checked' : '') + ' /><span>Asked permission before hold (R27)</span></label>' +
              '<label class="checkbox-pill"><input type="checkbox" data-fi2-field="etiquette.empathyGiven"' + (sess.etiquette.empathyGiven ? ' checked' : '') + ' /><span>Delivered empathy statement (R27)</span></label>' +
            '</div>' +
          '</div>' +

          '<div class="card">' +
            '<div class="card-header"><h3 class="card-title">Screen 5 · Readiness Gates, Special Routing &amp; Channel Simulator</h3></div>' +
            '<div class="grid-3" style="gap:10px; margin-bottom:10px;">' +
              '<div class="form-group"><label class="form-label">Workflow Decision / Outcome</label>' +
                '<select class="select" data-fi2-field="outcome">' +
                  '<option value="SCHEDULE"' + (sess.outcome === 'SCHEDULE' ? ' selected' : '') + '>Schedule Inspection w/ City or HCD</option>' +
                  '<option value="HOLD"' + (sess.outcome === 'HOLD' ? ' selected' : '') + '>Place ON HOLD (HERS / Ladder / Missing OG)</option>' +
                  '<option value="REASSIGN"' + (sess.outcome === 'REASSIGN' ? ' selected' : '') + '>Special Case Reassign (Sec 7)</option>' +
                  '<option value="DUPLICATE_REQUEST"' + (sess.outcome === 'DUPLICATE_REQUEST' ? ' selected' : '') + '>Request Duplicate / Expired Recovery (Sec 11)</option>' +
                '</select>' +
              '</div>' +
              '<div class="form-group"><label class="form-label">Special Owner Reassignment (R08/R10/R12)</label>' +
                '<select class="select" data-fi2-field="reassignedTo">' +
                  '<option value=""' + (!sess.reassignedTo ? ' selected' : '') + '>No Reassignment (Keep in My Queue)</option>' +
                  '<option value="Mike"' + (sess.reassignedTo === 'Mike' ? ' selected' : '') + '>Mike (Riverside Self-Cert Approved)</option>' +
                  '<option value="Christian Christobal"' + (sess.reassignedTo === 'Christian Christobal' ? ' selected' : '') + '>Christian Christobal (Palm Desert Virtual)</option>' +
                  '<option value="Jess and Jose"' + (sess.reassignedTo === 'Jess and Jose' ? ' selected' : '') + '>Jess and Jose (SC North Ladder/Tech)</option>' +
                  '<option value="Vicki Hidalgo"' + (sess.reassignedTo === 'Vicki Hidalgo' ? ' selected' : '') + '>Vicki Hidalgo (SC Special Plumbing)</option>' +
                  '<option value="Karen Brown"' + (sess.reassignedTo === 'Karen Brown' ? ' selected' : '') + '>Karen Brown (Out-of-State Electrical)</option>' +
                '</select>' +
              '</div>' +
              '<div class="form-group"><label class="form-label">Duplicate / Expired Path (R26)</label>' +
                '<select class="select" data-fi2-field="duplicatePath">' +
                  '<option value=""' + (!sess.duplicatePath ? ' selected' : '') + '>N/A</option>' +
                  '<option value="ca-inspections-dept"' + (sess.duplicatePath === 'ca-inspections-dept' ? ' selected' : '') + '>California: Inspections Dept + CC John Nethercut</option>' +
                  '<option value="out-of-state-dulce-helio"' + (sess.duplicatePath === 'out-of-state-dulce-helio' ? ' selected' : '') + '>Out-of-State: Submit to Dulce via Helio</option>' +
                '</select>' +
              '</div>' +
            '</div>' +

            '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">' +
              '<button type="button" class="btn ' + (sess.contactedRobertMagana ? 'btn-emerald' : 'btn-secondary') + ' btn-xs" data-action="fi2-contact-robert">' + (sess.contactedRobertMagana ? '✓ Emailed Robert Magana (R08/R11)' : 'Contact Robert Magana (Riverside / iPermit Ladder)') + '</button>' +
              '<button type="button" class="btn ' + (sess.forwardedPhotos ? 'btn-emerald' : 'btn-secondary') + ' btn-xs" data-action="fi2-forward-photos">' + (sess.forwardedPhotos ? '✓ Photos Forwarded (R10)' : 'Forward Install Photos (Palm Desert R10)') + '</button>' +
              '<label class="checkbox-pill"><input type="checkbox" data-fi2-field="duplicateSubjectHasJobNumber"' + (sess.duplicateSubjectHasJobNumber ? ' checked' : '') + ' /><span>Duplicate email subject starts w/ Job #</span></label>' +
              '<label class="checkbox-pill"><input type="checkbox" data-fi2-field="duplicateCcJohn"' + (sess.duplicateCcJohn ? ' checked' : '') + ' /><span>CC John Nethercut</span></label>' +
              '<label class="checkbox-pill"><input type="checkbox" data-fi2-field="hasTwoWeekTag"' + (sess.hasTwoWeekTag ? ' checked' : '') + ' /><span>2-Week Follow-Up Tag</span></label>' +
            '</div>' +

            (sess.outcome === 'SCHEDULE' ? renderChannelSimulator(scen, sess) : '<div class="fi2-note-bar">Channel booking skipped because Workflow Decision is set to <strong>' + esc(sess.outcome) + '</strong>. Proceed to iPermit Pro status/notes and Submit &amp; Grade below.</div>') +
          '</div>' +

          '<form id="form-fi2-grade" class="card" style="display:flex; flex-direction:column; gap:12px;">' +
            '<div class="card-header"><h3 class="card-title">Screen 3 Close-Out · Bottom-to-Top iPermit Pro Update (R18–R25)</h3></div>' +
            '<div class="fi2-subbox">' +
              '<div class="field-label">Step 1 · Upload Proof FIRST (`Job# Final Inspection - Channel`)</div>' +
              '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
                '<input class="input" style="flex:1; min-width:240px;" type="text" data-fi2-field="proofFilename" placeholder="' + esc(job.jobNumber) + ' Final Inspection - ' + esc(formatChannelLabel(sess.channelUsed || 'Portal')) + '" value="' + esc(sess.proofFilename) + '" />' +
                '<button type="button" class="btn ' + (sess.proofUploaded ? 'btn-emerald' : 'btn-primary') + ' btn-sm" data-action="fi2-upload-proof">' + (sess.proofUploaded ? '✓ Proof Uploaded' : 'Upload Proof Screenshot / Log') + '</button>' +
              '</div>' +
            '</div>' +

            '<div class="grid-3" style="gap:10px;">' +
              '<div class="form-group"><label class="form-label">Call Log Item 1 · Job Source</label><input class="input" type="text" data-fi2-field="callLogSource" value="' + esc(sess.callLogSource) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Call Log Item 2 · Inspection Details</label><input class="input" type="text" data-fi2-field="callLogDetails" placeholder="e.g., Final Plumbing confirmed w/ Conf #" value="' + esc(sess.callLogDetails) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Call Log Item 3 · Scheduling Channel</label><input class="input" type="text" data-fi2-field="callLogChannel" placeholder="e.g., Portal / Voicemail / IVR" value="' + esc(sess.callLogChannel) + '" /></div>' +
            '</div>' +

            '<div class="grid-3" style="gap:10px;">' +
              '<div class="form-group"><label class="form-label">Inspection Status</label>' +
                '<select class="select" data-fi2-field="status">' +
                  '<option value="PENDING"' + (sess.status === 'PENDING' ? ' selected' : '') + '>PENDING</option>' +
                  '<option value="FINAL_SCHEDULED"' + (sess.status === 'FINAL_SCHEDULED' ? ' selected' : '') + '>FINAL_SCHEDULED</option>' +
                  '<option value="ON_HOLD"' + (sess.status === 'ON_HOLD' ? ' selected' : '') + '>ON_HOLD</option>' +
                  '<option value="NEEDS_ATTENTION"' + (sess.status === 'NEEDS_ATTENTION' ? ' selected' : '') + '>NEEDS_ATTENTION</option>' +
                '</select>' +
              '</div>' +
              '<div class="form-group"><label class="form-label">Requirements</label>' +
                '<select class="select" data-fi2-field="requirements">' +
                  '<option value="Standard"' + (sess.requirements === 'Standard' ? ' selected' : '') + '>Standard</option>' +
                  '<option value="Contractor Onsite"' + (sess.requirements === 'Contractor Onsite' ? ' selected' : '') + '>Contractor Onsite</option>' +
                '</select>' +
              '</div>' +
              '<div class="form-group"><label class="form-label">Schedule With</label><input class="input" type="text" data-fi2-field="scheduledWith" placeholder="Portal / Inspector / City" value="' + esc(sess.scheduledWith) + '" /></div>' +
            '</div>' +

            '<div>' +
              '<div class="field-label" style="margin-bottom:6px;">External Note 6-Item Checklist (R21)</div>' +
              '<div class="grid-3" style="gap:6px;">' +
                extChecklistDefs.map(function (ed) {
                  var checked = Boolean(sess.externalNoteChecks && sess.externalNoteChecks[ed.key]);
                  return '<label class="checkbox-pill"><input type="checkbox" data-fi2-field="externalNoteChecks.' + ed.key + '"' + (checked ? ' checked' : '') + ' /><span>' + esc(ed.label) + '</span></label>';
                }).join('') +
              '</div>' +
            '</div>' +

            '<div class="fi2-subbox">' +
              '<div class="field-label">Final Step · Homeowner Confirmation (Send LAST · R22–R25)</div>' +
              '<div class="grid-2" style="gap:8px; margin-bottom:8px;">' +
                '<select class="select" data-fi2-field="templateVariant">' +
                  '<option value="hoConfirmNoLadder"' + (sess.templateVariant === 'hoConfirmNoLadder' ? ' selected' : '') + '>Homeowner Confirmation — No Ladder</option>' +
                  '<option value="hoConfirmHoLadder"' + (sess.templateVariant === 'hoConfirmHoLadder' ? ' selected' : '') + '>Homeowner Confirmation — Homeowner Ladder</option>' +
                  '<option value="hoConfirmContractorLadder"' + (sess.templateVariant === 'hoConfirmContractorLadder' ? ' selected' : '') + '>Homeowner Confirmation — Contractor Ladder</option>' +
                  '<option value="hersHold"' + (sess.templateVariant === 'hersHold' ? ' selected' : '') + '>HERS Incomplete HOLD Notice</option>' +
                  '<option value="duplicateCcJohn"' + (sess.templateVariant === 'duplicateCcJohn' ? ' selected' : '') + '>Duplicate Request (Inspections Dept + CC John)</option>' +
                  '<option value="palmDesertPhoto"' + (sess.templateVariant === 'palmDesertPhoto' ? ' selected' : '') + '>Palm Desert Virtual Photo Forward</option>' +
                  '<option value="contractorLadderHold"' + (sess.templateVariant === 'contractorLadderHold' ? ' selected' : '') + '>iPermit Ladder Hold (Robert Magana Pending)</option>' +
                  '<option value="reassigned"' + (sess.templateVariant === 'reassigned' ? ' selected' : '') + '>Internal Reassignment Only (No Date Sent)</option>' +
                '</select>' +
                '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
                  '<label class="checkbox-pill"><input type="checkbox" data-fi2-field="includeHersWording"' + (sess.includeHersWording ? ' checked' : '') + ' /><span>Include CA HERS wording</span></label>' +
                  '<label class="checkbox-pill"><input type="checkbox" data-fi2-field="timeframeValidated"' + (sess.timeframeValidated ? ' checked' : '') + ' /><span>Validated city timeframe (R24)</span></label>' +
                '</div>' +
              '</div>' +
              '<div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center; justify-content:space-between;">' +
                '<div style="display:flex; gap:10px; flex-wrap:wrap;">' +
                  '<label class="checkbox-pill"><input type="checkbox" data-fi2-field="disclaimerIncluded"' + (sess.disclaimerIncluded ? ' checked' : '') + ' /><span>Include "Dates &amp; timeframes NOT guaranteed" (R22)</span></label>' +
                  '<label class="checkbox-pill"><input type="checkbox" data-fi2-field="quotedMailingEstimate"' + (sess.quotedMailingEstimate ? ' checked' : '') + ' /><span>Quote 4–6 wk mailing ETA (Trap R25!)</span></label>' +
                '</div>' +
                '<button type="button" class="btn ' + (sess.textSent ? 'btn-emerald' : 'btn-secondary') + ' btn-sm" data-action="fi2-send-text">' + (sess.textSent ? '✓ Confirmation Sent Last' : 'Send Homeowner Text Confirmation (Last)') + '</button>' +
              '</div>' +
            '</div>' +

            '<div class="modal-actions" style="justify-content:space-between;">' +
              '<button type="button" class="btn btn-secondary btn-sm" data-action="fi2-reset-scen">Reset Scenario</button>' +
              '<button type="submit" class="btn btn-primary">Grade &amp; Submit Scenario (Rules R01–R27)</button>' +
            '</div>' +
          '</form>' +
        '</section>' +
      '</div>';
  }

  function renderFiSimulator(state) {
    var scenarios = getScenarios();
    var emp = Solari.Store.getActiveEmployee();
    var attempts = (state.simAttempts || []).filter(function (a) { return a.employeeId === emp.id; });
    var passedScens = {};
    attempts.forEach(function (a) {
      if (a.passed || a.score >= 80 && !a.criticalCount) passedScens[a.scenarioId] = true;
    });
    var scores = Object.keys(passedScens).length;
    var tabDefs = [
      { id: 'workspace', label: 'Simulation Workspace' },
      { id: 'dashboard', label: 'Dashboard & Trainer (' + scenarios.length + ')' },
      { id: 'onboarding', label: 'Onboarding Checklist & Quiz' },
      { id: 'sop', label: 'Polished SOP v1.3' },
      { id: 'results', label: 'Results & Rule Review' }
    ];

    var body = '';
    if (uiState.activeTab === 'dashboard') body = renderDashboardTab(state);
    else if (uiState.activeTab === 'onboarding') body = renderOnboardingTab();
    else if (uiState.activeTab === 'sop') body = renderSopTab();
    else if (uiState.activeTab === 'results') body = renderResultsTab();
    else body = renderWorkspaceTab(state);

    return '' +
      '<div class="card" style="margin-bottom:14px; background:linear-gradient(135deg, rgba(30,58,138,0.08), rgba(16,185,129,0.08)); border-color:rgba(30,58,138,0.25);">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">' +
          '<div>' +
            '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
              '<span class="qa-env-badge">FI02 v1.3 SIMULATOR</span>' +
              '<h2 style="margin:0; font-size:17px;">FI Scheduler Trainer — Final Inspections &amp; Onboarding</h2>' +
            '</div>' +
            '<p style="margin:3px 0 0; font-size:12px; color:var(--text-secondary);">Fictional training sandbox implementing FI02 v1.3 SOP, 10 starter scenarios, 27 graded rules (R01–R27), and Guided/Exam modes.</p>' +
          '</div>' +
          '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
            '<span class="status-pill status-billable tabular">Passed: ' + scores + ' / ' + scenarios.length + '</span>' +
            '<div class="am-tabs" style="margin:0;">' +
              '<button type="button" class="am-tab' + (uiState.mode === 'guided' ? ' active' : '') + '" data-action="fi2-set-mode" data-mode="guided">Guided Mode</button>' +
              '<button type="button" class="am-tab' + (uiState.mode === 'exam' ? ' active' : '') + '" data-action="fi2-set-mode" data-mode="exam">Exam Mode</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="am-tabs" style="margin:10px 0 0;">' +
          tabDefs.map(function (t) {
            return '<button type="button" class="am-tab' + (uiState.activeTab === t.id ? ' active' : '') + '" data-action="fi2-tab" data-tab="' + t.id + '">' + esc(t.label) + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      body;
  }

  function setFieldPath(obj, path, value) {
    var parts = String(path || '').split('.');
    var cur = obj;
    for (var i = 0; i < parts.length - 1; i++) {
      if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = value;
  }

  function handleChange(el) {
    if (!el) return;
    if (el.dataset.fi2Global) {
      uiState[el.dataset.fi2Global] = el.value;
      Solari.UI.renderAll();
      return;
    }
    if (el.dataset.fi2OnbStep) {
      uiState.onboarding.checked[el.dataset.fi2OnbStep] = Boolean(el.checked);
      saveOnboardingState(uiState.onboarding);
      Solari.UI.renderAll();
      return;
    }
    if (el.dataset.fi2QuizId) {
      uiState.onboarding.quizAnswers[el.dataset.fi2QuizId] = Number(el.value);
      saveOnboardingState(uiState.onboarding);
      return;
    }
    if (el.dataset.fi2Field) {
      var scen = getSelectedScenario();
      if (!scen) return;
      var sess = getSession(scen.id);
      var field = el.dataset.fi2Field;
      var val = el.type === 'checkbox' ? Boolean(el.checked) : el.value;
      setFieldPath(sess, field, val);
      if (field === 'status' || field === 'callLogDetails' || field === 'callLogChannel' || field === 'requirements' || field.indexOf('externalNoteChecks.') === 0) {
        recordCloseoutEdit(sess);
        if (field === 'status' && val === 'FINAL_SCHEDULED' && sess.channelUsed === 'email' && !sess.channelConfirmed) {
          sess.markedScheduledBeforeEmailReply = true;
        }
      }
      if (field === 'outcome' && val === 'SCHEDULE' && !sess.channelUsed) {
        sess.channelUsed = (scen.cityGuide && scen.cityGuide.channel) || 'portal';
      }
      if (field === 'outcome' && val === 'HOLD') {
        sess.status = 'ON_HOLD';
      }
      if (field === 'outcome' && val === 'DUPLICATE_REQUEST') {
        sess.status = 'NEEDS_ATTENTION';
      }
    }
  }

  function gradeCurrentScenario(customSession) {
    var scen = getSelectedScenario();
    if (!scen) return null;
    var sess = customSession || getSession(scen.id);
    var res = getEngine().evaluateSession(scen, sess, uiState.mode);
    uiState.lastResult = res;
    uiState.activeTab = 'results';
    if (Solari.Store && typeof Solari.Store.recordSimAttempt === 'function') {
      Solari.Store.recordSimAttempt(res);
    }
    return res;
  }

  function handleAction(action, target) {
    var scen = getSelectedScenario();
    var sess = scen ? getSession(scen.id) : {};
    var emp = (Solari.Store && Solari.Store.getActiveEmployee) ? Solari.Store.getActiveEmployee() : { name: 'Scheduler' };

    if (action === 'fi2-tab' && target.dataset.tab) {
      if (VALID_TABS.indexOf(target.dataset.tab) !== -1) uiState.activeTab = target.dataset.tab;
    } else if (action === 'fi2-set-mode' && target.dataset.mode) {
      uiState.mode = target.dataset.mode === 'exam' ? 'exam' : 'guided';
    } else if (action === 'fi2-select-scen' || action === 'fi2-launch-scen') {
      uiState.selectedId = target.dataset.scenId;
      uiState.activeTab = 'workspace';
      uiState.lastResult = null;
    } else if (action === 'fi2-reset-scen' && scen) {
      uiState.sessions[scen.id] = getEngine().createInitialSession(scen);
      uiState.lastResult = null;
      uiState.activeTab = 'workspace';
    } else if (action === 'fi2-verify-jotform') {
      sess.jotformVerified = true;
    } else if (action === 'fi2-audit-boxes') {
      sess.statusAudited = true;
    } else if (action === 'fi2-open-notes') {
      sess.notesOpened = true;
    } else if (action === 'fi2-assign-self') {
      sess.assignedTo = emp.name || 'Scheduler';
    } else if (action === 'fi2-toggle-oos') {
      sess.outOfStateMode = !sess.outOfStateMode;
    } else if (action === 'fi2-airtable-tab') {
      uiState.airtableTab = target.dataset.tab === 'contractor' ? 'contractor' : 'city';
      if (uiState.airtableTab === 'city') sess.airtableCityOpened = true;
      else sess.airtableContractorOpened = true;
    } else if (action === 'fi2-probe' && target.dataset.probeKey) {
      sess.probesAsked[target.dataset.probeKey] = true;
    } else if (action === 'fi2-contact-robert') {
      sess.contactedRobertMagana = true;
    } else if (action === 'fi2-forward-photos') {
      sess.forwardedPhotos = true;
    } else if (action === 'fi2-select-channel' && target.dataset.channel) {
      sess.channelUsed = target.dataset.channel;
    } else if (action === 'fi2-ivr-key') {
      sess.channelUsed = 'automatedPhone';
      sess.ivrDigitsEntered = String(sess.ivrDigitsEntered || '') + String(target.dataset.digit || '');
    } else if (action === 'fi2-ivr-fill-permit' && scen) {
      sess.channelUsed = 'automatedPhone';
      sess.ivrDigitsEntered = String(scen.job.permitNumber || '') + '#390';
    } else if (action === 'fi2-ivr-clear') {
      sess.ivrDigitsEntered = '';
    } else if (action === 'fi2-insert-vm-template' && scen) {
      sess.channelUsed = 'voicemail';
      sess.voicemailScript = 'May I please request an inspection? Permit number is ' + scen.job.permitNumber + ', project address is ' + scen.job.address + ', type of inspection is ' + scen.job.inspectionType + ', contact ' + scen.job.homeowner.name + ' ' + scen.job.homeowner.phone + ', gate code ' + scen.job.gateCode + '. Repeating Permit # ' + scen.job.permitNumber + ' and project address ' + scen.job.address + '. Thank you.';
    } else if (action === 'fi2-channel-submit') {
      if (!sess.channelUsed && scen && scen.cityGuide) sess.channelUsed = scen.cityGuide.channel || 'portal';
      sess.channelSubmitted = true;
      if (sess.channelUsed === 'portal' || sess.channelUsed === 'automatedPhone' || sess.channelUsed === 'voicemail' || sess.channelUsed === 'textLine') {
        sess.channelConfirmed = true;
        sess.scheduledWithCity = true;
      }
      if (sess.channelUsed === 'email') {
        sess.channelConfirmed = false;
      }
    } else if (action === 'fi2-channel-confirm') {
      sess.channelConfirmed = true;
      sess.scheduledWithCity = true;
    } else if (action === 'fi2-upload-proof' && scen) {
      sess.proofUploadedSeq = nextSeq(sess);
      sess.proofUploaded = true;
      if (!sess.proofFilename || !String(sess.proofFilename).trim()) {
        sess.proofFilename = scen.job.jobNumber + ' Final Inspection - ' + formatChannelLabel(sess.channelUsed || 'Portal');
      }
    } else if (action === 'fi2-send-text') {
      sess.textSentSeq = nextSeq(sess);
      sess.textSent = true;
    } else if (action === 'fi2-script-tab' && target.dataset.tab) {
      uiState.scriptTab = target.dataset.tab;
    } else if (action === 'fi2-copy-script') {
      var stxt = getSuggestedScript(scen, uiState.scriptTab);
      if (stxt && global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
        global.navigator.clipboard.writeText(stxt);
      }
      if (Solari.UI && Solari.UI.showToast) Solari.UI.showToast('FI02 SOP script copied.');
    } else if (action === 'fi2-bot-quick') {
      askAiBot(target.dataset.prompt || '');
    } else if (action === 'fi2-bot-clear' && scen) {
      delete uiState.botMessages[scen.id];
    } else if (action === 'fi2-onb-grade-quiz') {
      uiState.onboarding.quizSubmitted = true;
      saveOnboardingState(uiState.onboarding);
    } else if (action === 'fi2-onb-reset') {
      uiState.onboarding = { checked: {}, quizAnswers: {}, quizSubmitted: false };
      saveOnboardingState(uiState.onboarding);
    } else if (action === 'fi2-export-csv') {
      var st = Solari.Store.getState();
      var csv = getEngine().exportAttemptsCsv(st.simAttempts || []);
      try {
        var blob = new global.Blob([csv], { type: 'text/csv;charset=utf-8' });
        var url = global.URL.createObjectURL(blob);
        var a = global.document.createElement('a');
        a.href = url;
        a.download = 'fi02-trainer-scorecards.csv';
        a.click();
        global.URL.revokeObjectURL(url);
      } catch (e) {}
      if (Solari.UI && Solari.UI.showToast) Solari.UI.showToast('Exported FI02 scorecards CSV.');
    } else if (action === 'fi2-clear-attempts') {
      if (Solari.Store && typeof Solari.Store.clearSimAttempts === 'function') {
        Solari.Store.clearSimAttempts();
      }
    }
  }

  function handleSubmit(formId) {
    if (formId === 'form-fi2-grade') {
      var res = gradeCurrentScenario();
      if (res && Solari.UI && Solari.UI.showToast) {
        Solari.UI.showToast('FI02 graded: ' + res.score + '% (' + (res.passed ? 'Passed' : 'Needs Coaching') + ')');
      }
    } else if (formId === 'form-fi2-bot') {
      var inp = global.document && global.document.getElementById('fi-bot-input');
      var txt = inp ? String(inp.value || '').trim() : '';
      if (txt) askAiBot(txt);
    }
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.FiSimulator = {
    get SCENARIOS() { return getScenarios(); },
    render: renderFiSimulator,
    selectScenario: function (id) {
      uiState.selectedId = id;
      uiState.lastResult = null;
    },
    setTab: function (tab) {
      if (VALID_TABS.indexOf(tab) !== -1) uiState.activeTab = tab;
    },
    setMode: function (mode) {
      uiState.mode = mode === 'exam' ? 'exam' : 'guided';
    },
    getMode: function () { return uiState.mode; },
    getTab: function () { return uiState.activeTab; },
    getSession: getSession,
    resetScenario: function (id) {
      var sc = getScenarios().find(function (s) { return s.id === (id || uiState.selectedId); });
      if (sc) uiState.sessions[sc.id] = getEngine().createInitialSession(sc);
      uiState.lastResult = null;
    },
    markProbe: function (key) {
      var scen = getSelectedScenario();
      if (scen) getSession(scen.id).probesAsked[key] = true;
    },
    toggleReference: function () {
      uiState.activeTab = uiState.activeTab === 'sop' ? 'workspace' : 'sop';
    },
    selectScriptTab: function (tab) {
      uiState.scriptTab = tab || 'opening';
    },
    getSuggestedScript: function () {
      return getSuggestedScript(getSelectedScenario(), uiState.scriptTab);
    },
    askAiBot: askAiBot,
    clearBotChat: function () {
      var scen = getSelectedScenario();
      if (scen) delete uiState.botMessages[scen.id];
    },
    gradeSubmission: function (customSession) {
      return gradeCurrentScenario(customSession);
    },
    handleAction: handleAction,
    handleSubmit: handleSubmit,
    handleChange: handleChange
  };
})(window);
