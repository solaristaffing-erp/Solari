(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var PIN_STORAGE_KEY = 'solari_pinned_client_tools_v1';

  var ctUi = {
    client: 'All',
    workflow: 'All',
    search: '',
    pinnedOnly: false,
    expandedSops: {},
    pinnedIds: loadPinnedIds()
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function loadPinnedIds() {
    try {
      var raw = global.localStorage ? global.localStorage.getItem(PIN_STORAGE_KEY) : '';
      var arr = raw ? JSON.parse(raw) : [];
      var map = {};
      if (Array.isArray(arr)) {
        arr.forEach(function (id) { if (id) map[String(id)] = true; });
      }
      return map;
    } catch (e) {
      return {};
    }
  }

  function savePinnedIds() {
    try {
      if (!global.localStorage) return;
      var list = Object.keys(ctUi.pinnedIds).filter(function (k) { return ctUi.pinnedIds[k]; });
      global.localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(list));
    } catch (e) {}
  }

  function isPinned(toolId) {
    return Boolean(toolId && ctUi.pinnedIds[toolId]);
  }

  function togglePin(toolId) {
    if (!toolId) return false;
    ctUi.pinnedIds[toolId] = !ctUi.pinnedIds[toolId];
    if (!ctUi.pinnedIds[toolId]) delete ctUi.pinnedIds[toolId];
    savePinnedIds();
    return Boolean(ctUi.pinnedIds[toolId]);
  }

  function extractDomain(url) {
    try {
      return new URL(url).hostname.replace(/^www\./i, '');
    } catch (e) {
      return '';
    }
  }

  function resolveToolUrl(tool, activeEmp) {
    if (!tool) return '#';
    if (tool.dynamicUsBrowser && Solari.Store && typeof Solari.Store.resolveUsBrowserUrlForEmployee === 'function') {
      var resolved = Solari.Store.resolveUsBrowserUrlForEmployee(activeEmp || null);
      if (resolved && resolved.url) return resolved.url;
    }
    return tool.url || '#';
  }

  function getSopMetadata(workflowId, workflowName) {
    var playbooks = (Solari.Data && Solari.Data.WORKSPACE_PLAYBOOKS) || {};
    var pb = workflowId && playbooks[workflowId] ? playbooks[workflowId] : null;
    if (!pb && workflowName) {
      Object.keys(playbooks).some(function (k) {
        if (String(playbooks[k].title || '').toLowerCase() === String(workflowName).toLowerCase()) {
          pb = playbooks[k];
          workflowId = workflowId || k;
          return true;
        }
        return false;
      });
    }

    if (workflowId === 'ipermit-invoice' && Solari.Data && Array.isArray(Solari.Data.INVOICING_SOP)) {
      return {
        sla: pb ? pb.sla : 'Same-Day Billing Reconciliation',
        steps: Solari.Data.INVOICING_SOP.slice(),
        contactsNote: ''
      };
    }
    if (workflowId === 'ipermit-final-inspection' && Solari.Fi02Data && Solari.Fi02Data.SOP_V13) {
      var fiSop = Solari.Fi02Data.SOP_V13;
      var seq = Array.isArray(fiSop.masterSequence)
        ? fiSop.masterSequence.map(function (item) {
            return item.step + '. ' + item.name + ': ' + item.detail;
          })
        : (pb ? pb.steps : []);
      return {
        sla: pb ? pb.sla : '24h Turnaround · >= 97% QA',
        steps: seq,
        contactsNote: 'Direct Line: 855-742-8171 · Inspections: ipermitinspectionsdept@ipermitusa.com · HERS: hers@ipermitusa.com · Mailing: mailing@ipermitusa.com'
      };
    }
    if (pb) {
      return {
        sla: pb.sla || '',
        steps: Array.isArray(pb.steps) ? pb.steps.map(function (st, idx) { return (idx + 1) + '. ' + st; }) : [],
        contactsNote: ''
      };
    }
    if (workflowId === 'solari-shared' || String(workflowName || '').toLowerCase().indexOf('shared') !== -1) {
      return {
        sla: 'Core Team Portals & US Browser',
        steps: [
          '1. Final Inspection schedulers: open Dedicated US Browser (your isolated seat is auto-assigned per agent).',
          '2. Use Solari Team Chat (Rocket.Chat) for shift handoffs, escalations, and real-time lead support.',
          '3. Open Google Workspace / Docs for shared trackers and playbook revisions.'
        ],
        contactsNote: ''
      };
    }
    return { sla: '', steps: [], contactsNote: '' };
  }

  function renderClientTools(state) {
    var s = state || Solari.Store.getState();
    var activeEmp = Solari.Store.getActiveEmployee ? Solari.Store.getActiveEmployee() : null;
    var tools = Solari.Store.getClientTools ? Solari.Store.getClientTools() : (s.clientTools || []);
    var canManage = Boolean(
      (Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp()) ||
      Solari.Store.hasPermission('edit_employees') ||
      Solari.Store.hasPermission('manage_crm')
    );

    // Distinct ordered clients from tools + Store.getClients()
    var clientOrder = ['iPermit', 'Solari'];
    var knownClients = {};
    tools.forEach(function (t) {
      var cl = String((t && t.client) || 'Shared').trim() || 'Shared';
      if (!knownClients[cl]) knownClients[cl] = true;
    });
    if (Solari.Store.getClients) {
      Solari.Store.getClients().forEach(function (c) {
        if (c && c.name && !knownClients[c.name]) knownClients[c.name] = true;
      });
    }
    var clientList = clientOrder.filter(function (c) { return knownClients[c]; });
    Object.keys(knownClients).sort().forEach(function (c) {
      if (clientList.indexOf(c) === -1) clientList.push(c);
    });

    if (ctUi.client !== 'All' && !knownClients[ctUi.client]) {
      ctUi.client = 'All';
    }

    var clientScopedTools = ctUi.client === 'All'
      ? tools
      : tools.filter(function (t) { return String(t.client || '') === ctUi.client; });

    // Distinct ordered workflows within current client scope
    var wfPreferred = ['Final Inspection', 'Invoice', 'Permit Application', 'Auditing', 'Mailing', 'Shared / Internal'];
    var wfCounts = {};
    clientScopedTools.forEach(function (t) {
      var wf = String((t && t.workflow) || 'General').trim() || 'General';
      wfCounts[wf] = (wfCounts[wf] || 0) + 1;
    });
    var workflowList = wfPreferred.filter(function (wf) { return Boolean(wfCounts[wf]); });
    Object.keys(wfCounts).sort().forEach(function (wf) {
      if (workflowList.indexOf(wf) === -1) workflowList.push(wf);
    });

    if (ctUi.workflow !== 'All' && !wfCounts[ctUi.workflow]) {
      ctUi.workflow = 'All';
    }

    var query = String(ctUi.search || '').trim().toLowerCase();
    var filteredTools = clientScopedTools.filter(function (t) {
      if (!t) return false;
      var wf = String(t.workflow || 'General').trim() || 'General';
      if (ctUi.workflow !== 'All' && wf !== ctUi.workflow) return false;
      if (ctUi.pinnedOnly && !isPinned(t.id)) return false;
      if (query) {
        var hay = [t.name, t.client, wf, t.tag, t.sopStep, t.desc, t.url].join(' ').toLowerCase();
        if (hay.indexOf(query) === -1) return false;
      }
      return true;
    });

    // Pinned quick-access strip
    var pinnedTools = tools.filter(function (t) { return t && isPinned(t.id); });
    var pinnedHtml = '';
    if (pinnedTools.length) {
      pinnedHtml =
        '<div class="card ct-pinned-card">' +
          '<div class="card-header" style="margin-bottom:8px;">' +
            '<h2 class="card-title">★ Pinned Quick Links</h2>' +
            '<span class="status-pill status-in tabular">' + pinnedTools.length + ' pinned</span>' +
          '</div>' +
          '<div class="ct-pinned-strip">' +
            pinnedTools.map(function (t) {
              var href = resolveToolUrl(t, activeEmp);
              return '<div class="ct-pinned-chip">' +
                '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" class="ct-pinned-anchor">' +
                  '<strong>' + esc(t.name) + '</strong>' +
                  '<span class="muted">' + esc((t.client || '') + ' · ' + (t.workflow || '')) + ' ↗</span>' +
                '</a>' +
                '<button type="button" class="btn-ghost btn-xs ct-pin-btn is-pinned" data-action="ct-toggle-pin" data-tool-id="' + esc(t.id) + '" title="Unpin quick link">★</button>' +
              '</div>';
            }).join('') +
          '</div>' +
        '</div>';
    }

    // Client tabs HTML
    var clientTabsHtml = ['All'].concat(clientList).map(function (cl) {
      var cnt = cl === 'All'
        ? tools.length
        : tools.filter(function (t) { return String(t.client || '') === cl; }).length;
      var isAct = ctUi.client === cl;
      return '<button type="button" class="ct-client-tab' + (isAct ? ' is-active' : '') + '" data-action="ct-select-client" data-client="' + esc(cl) + '">' +
        '<span>' + esc(cl === 'All' ? 'All Clients' : cl) + '</span>' +
        '<span class="ats-stage-count tabular">' + cnt + '</span>' +
      '</button>';
    }).join('');

    // Workflow pills HTML
    var wfPillsHtml = ['All'].concat(workflowList).map(function (wf) {
      var cnt = wf === 'All' ? clientScopedTools.length : (wfCounts[wf] || 0);
      var isAct = ctUi.workflow === wf;
      return '<button type="button" class="ct-wf-pill' + (isAct ? ' is-active' : '') + '" data-action="ct-select-workflow" data-workflow="' + esc(wf) + '">' +
        '<span>' + esc(wf === 'All' ? 'All Workflows' : wf) + '</span>' +
        '<span class="ats-stage-count tabular">' + cnt + '</span>' +
      '</button>';
    }).join('');

    var hasActiveFilters = Boolean(ctUi.client !== 'All' || ctUi.workflow !== 'All' || query || ctUi.pinnedOnly);

    // Group filteredTools by Client -> Workflow
    var groupMap = {};
    var groupOrder = [];
    filteredTools.forEach(function (t) {
      var cl = String(t.client || 'Shared').trim() || 'Shared';
      var wf = String(t.workflow || 'General').trim() || 'General';
      var gKey = cl + '::' + wf;
      if (!groupMap[gKey]) {
        groupMap[gKey] = {
          key: gKey,
          client: cl,
          workflow: wf,
          workflowId: t.workflowId || '',
          tools: []
        };
        groupOrder.push(gKey);
      }
      if (!groupMap[gKey].workflowId && t.workflowId) {
        groupMap[gKey].workflowId = t.workflowId;
      }
      groupMap[gKey].tools.push(t);
    });

    // Sort groups by client order then preferred workflow order
    groupOrder.sort(function (aKey, bKey) {
      var ga = groupMap[aKey];
      var gb = groupMap[bKey];
      var ca = clientOrder.indexOf(ga.client);
      var cb = clientOrder.indexOf(gb.client);
      if (ca !== cb) {
        if (ca !== -1 && cb !== -1) return ca - cb;
        if (ca !== -1) return -1;
        if (cb !== -1) return 1;
        return ga.client.localeCompare(gb.client);
      }
      var wa = wfPreferred.indexOf(ga.workflow);
      var wb = wfPreferred.indexOf(gb.workflow);
      if (wa !== wb) {
        if (wa !== -1 && wb !== -1) return wa - wb;
        if (wa !== -1) return -1;
        if (wb !== -1) return 1;
        return ga.workflow.localeCompare(gb.workflow);
      }
      return 0;
    });

    var sectionsHtml = groupOrder.map(function (gKey) {
      var grp = groupMap[gKey];
      var sopMeta = getSopMetadata(grp.workflowId, grp.workflow);
      var sopExpanded = Boolean(ctUi.expandedSops[gKey]);
      var hasWorkspace = Boolean(grp.workflowId && grp.workflowId !== 'solari-shared' && Solari.Store.getProjectById && Solari.Store.getProjectById(grp.workflowId));

      var cardsHtml = grp.tools.map(function (tool) {
        var resolvedUrl = resolveToolUrl(tool, activeEmp);
        var domain = extractDomain(resolvedUrl);
        var pinned = isPinned(tool.id);
        var usSeatBadge = '';
        if (tool.dynamicUsBrowser && Solari.Store && typeof Solari.Store.resolveUsBrowserUrlForEmployee === 'function') {
          var seatRes = Solari.Store.resolveUsBrowserUrlForEmployee(activeEmp || null);
          if (seatRes && seatRes.isDedicated) {
            usSeatBadge = '<span class="status-pill status-in" style="padding:1px 6px; font-size:10px;">Your Isolated US Seat</span>';
          }
        }
        return '<div class="ct-tool-card">' +
          '<div class="ct-tool-top">' +
            '<div style="min-width:0;">' +
              '<a href="' + esc(resolvedUrl) + '" target="_blank" rel="noopener noreferrer" class="ct-tool-title">' + esc(tool.name) + ' ↗</a>' +
              '<div class="ct-tool-domain">' + esc(domain || resolvedUrl) + '</div>' +
            '</div>' +
            '<button type="button" class="btn-ghost btn-xs ct-pin-btn' + (pinned ? ' is-pinned' : '') + '" data-action="ct-toggle-pin" data-tool-id="' + esc(tool.id) + '" title="' + (pinned ? 'Unpin from top bar' : 'Pin to top bar') + '">' + (pinned ? '★' : '☆') + '</button>' +
          '</div>' +
          '<div class="ct-tool-badges">' +
            '<span class="status-pill status-billable" style="padding:1px 6px; font-size:10px;">' + esc(tool.tag || 'Portal') + '</span>' +
            (tool.sopStep ? '<span class="status-pill status-out" style="padding:1px 6px; font-size:10px;">' + esc(tool.sopStep) + '</span>' : '') +
            (tool.requiresUsIp ? '<span class="status-pill status-break" style="padding:1px 6px; font-size:10px;">US IP Required</span>' : '') +
            usSeatBadge +
          '</div>' +
          '<div class="ct-tool-desc">' + esc(tool.desc || '') + '</div>' +
          '<div class="ct-tool-actions">' +
            '<a class="btn btn-primary btn-xs" href="' + esc(resolvedUrl) + '" target="_blank" rel="noopener noreferrer">Open ↗</a>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ct-copy-url" data-url="' + esc(resolvedUrl) + '" data-tool-name="' + esc(tool.name) + '">Copy URL</button>' +
            (canManage
              ? '<button type="button" class="btn btn-ghost btn-xs" data-action="open-edit-client-tool-modal" data-tool-id="' + esc(tool.id) + '">Edit</button>' +
                '<button type="button" class="btn btn-ghost btn-xs" style="color:var(--danger);" data-action="delete-client-tool" data-tool-id="' + esc(tool.id) + '">Delete</button>'
              : '') +
          '</div>' +
        '</div>';
      }).join('');

      var sopDrawerHtml = '';
      if (sopMeta.steps && sopMeta.steps.length) {
        sopDrawerHtml = '<div class="ct-sop-drawer"' + (sopExpanded ? '' : ' hidden') + '>' +
          '<div style="font-weight:700; font-size:12px; margin-bottom:6px;">SOP Workflow Sequence · ' + esc(grp.client) + ' — ' + esc(grp.workflow) + '</div>' +
          '<ol class="ct-sop-steps">' +
            sopMeta.steps.map(function (stepText) {
              return '<li>' + esc(stepText) + '</li>';
            }).join('') +
          '</ol>' +
          (sopMeta.contactsNote
            ? '<div style="font-size:11.5px; color:var(--text-muted); margin-top:8px; padding-top:6px; border-top:1px dashed var(--border);">' + esc(sopMeta.contactsNote) + '</div>'
            : '') +
        '</div>';
      }

      return '<div class="card ct-wf-section" data-ct-group="' + esc(gKey) + '">' +
        '<div class="card-header ct-wf-head">' +
          '<div>' +
            '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
              '<span class="status-pill status-in" style="font-size:11px;">' + esc(grp.client) + '</span>' +
              '<h2 class="card-title" style="margin:0;">' + esc(grp.workflow) + '</h2>' +
              '<span class="status-pill status-out tabular" style="font-size:11px;">' + grp.tools.length + ' tools</span>' +
            '</div>' +
            (sopMeta.sla ? '<div class="muted" style="font-size:12px; margin-top:3px;">SOP Target: ' + esc(sopMeta.sla) + '</div>' : '') +
          '</div>' +
          '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
            (sopMeta.steps && sopMeta.steps.length
              ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ct-toggle-sop" data-group-key="' + esc(gKey) + '">' +
                  (sopExpanded ? 'Hide SOP Steps ▴' : 'Show SOP Steps (' + sopMeta.steps.length + ') ▾') +
                '</button>'
              : '') +
            (grp.workflowId === 'ipermit-final-inspection'
              ? '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="fi-simulator">FI02 Simulation →</button>'
              : '') +
            (hasWorkspace
              ? '<button type="button" class="btn btn-primary btn-xs" data-action="ct-open-workspace" data-workflow-id="' + esc(grp.workflowId) + '">Open Workspace →</button>'
              : '') +
          '</div>' +
        '</div>' +
        sopDrawerHtml +
        '<div class="ct-tools-grid">' + cardsHtml + '</div>' +
      '</div>';
    }).join('');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Client Tools · Quick Links</h1>' +
          '<p class="page-subtitle">Portals, CRMs, and communication links organized by Client &amp; SOP Workflow</p>' +
        '</div>' +
        (canManage
          ? '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-primary btn-sm" data-action="open-add-client-tool-modal">+ Add Tool Link</button>' +
            '</div>'
          : '') +
      '</div>' +

      pinnedHtml +

      '<div class="card ct-filter-card">' +
        '<div class="ct-filter-row">' +
          '<div class="ct-filter-label">Client</div>' +
          '<div class="ct-client-tabs">' + clientTabsHtml + '</div>' +
        '</div>' +
        '<div class="ct-filter-row" style="margin-top:8px;">' +
          '<div class="ct-filter-label">Workflow</div>' +
          '<div class="ct-wf-pills">' + wfPillsHtml + '</div>' +
        '</div>' +
        '<div class="ct-search-row">' +
          '<input id="ct-search-input" class="input" type="search" placeholder="Search portals, SOP steps, tools (e.g. Zoho, QuickBooks, Airtable, RingCentral)..." value="' + esc(ctUi.search || '') + '" autocomplete="off" style="flex:1; min-width:220px;" />' +
          '<button type="button" class="btn btn-sm ' + (ctUi.pinnedOnly ? 'btn-primary' : 'btn-secondary') + '" data-action="ct-toggle-pinned-only">★ Pinned Only (' + pinnedTools.length + ')</button>' +
          (hasActiveFilters ? '<button type="button" class="btn btn-ghost btn-sm" data-action="ct-reset-filters">Reset Filters</button>' : '') +
        '</div>' +
      '</div>' +

      (sectionsHtml || '<div class="card"><div class="empty-state">No client tools match your current filter. Click "Reset Filters" to view all workflows.</div></div>');
  }

  function renderToolModalHtml(toolId, state) {
    var s = state || Solari.Store.getState();
    var tools = Solari.Store.getClientTools ? Solari.Store.getClientTools() : (s.clientTools || []);
    var existing = toolId ? tools.find(function (t) { return t && t.id === toolId; }) : null;
    var clientOptions = ['iPermit', 'Solari'];
    if (Solari.Store.getClients) {
      Solari.Store.getClients().forEach(function (c) {
        if (c && c.name && clientOptions.indexOf(c.name) === -1) clientOptions.push(c.name);
      });
    }
    var wfOptions = [
      { id: 'ipermit-final-inspection', name: 'Final Inspection' },
      { id: 'ipermit-invoice', name: 'Invoice' },
      { id: 'ipermit-permit-application', name: 'Permit Application' },
      { id: 'ipermit-auditing', name: 'Auditing' },
      { id: 'ipermit-mailing', name: 'Mailing' },
      { id: 'solari-shared', name: 'Shared / Internal' }
    ];
    if (Solari.Store.getAllProjects) {
      Solari.Store.getAllProjects().forEach(function (p) {
        if (p && !wfOptions.some(function (w) { return w.name === p.name; })) {
          wfOptions.push({ id: p.id, name: p.name });
        }
      });
    }
    var curClient = (existing && existing.client) || (ctUi.client !== 'All' ? ctUi.client : 'iPermit');
    var curWf = (existing && existing.workflow) || (ctUi.workflow !== 'All' ? ctUi.workflow : 'Final Inspection');

    return '<form id="form-client-tool" data-tool-id="' + esc(existing ? existing.id : '') + '" style="display:flex; flex-direction:column; gap:12px;">' +
      '<div class="grid-2">' +
        '<div class="form-group" style="margin:0;">' +
          '<label class="form-label" for="ct-tool-client">Client</label>' +
          '<input id="ct-tool-client" class="input" list="ct-client-datalist" required value="' + esc(curClient) + '" />' +
          '<datalist id="ct-client-datalist">' + clientOptions.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>' +
        '</div>' +
        '<div class="form-group" style="margin:0;">' +
          '<label class="form-label" for="ct-tool-workflow">Workflow</label>' +
          '<input id="ct-tool-workflow" class="input" list="ct-workflow-datalist" required value="' + esc(curWf) + '" />' +
          '<datalist id="ct-workflow-datalist">' + wfOptions.map(function (w) { return '<option value="' + esc(w.name) + '">'; }).join('') + '</datalist>' +
        '</div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="form-group" style="margin:0;">' +
          '<label class="form-label" for="ct-tool-name">Tool / Portal Name</label>' +
          '<input id="ct-tool-name" class="input" required value="' + esc(existing ? existing.name : '') + '" placeholder="e.g., iPermit Pro Portal" />' +
        '</div>' +
        '<div class="form-group" style="margin:0;">' +
          '<label class="form-label" for="ct-tool-tag">Category Tag</label>' +
          '<input id="ct-tool-tag" class="input" value="' + esc(existing ? existing.tag : 'Portal') + '" placeholder="Primary Portal, CRM, Billing..." />' +
        '</div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="form-group" style="margin:0;">' +
          '<label class="form-label" for="ct-tool-url">URL</label>' +
          '<input id="ct-tool-url" class="input" type="url" required value="' + esc(existing ? existing.url : '') + '" placeholder="https://..." />' +
        '</div>' +
        '<div class="form-group" style="margin:0;">' +
          '<label class="form-label" for="ct-tool-sop">SOP Reference</label>' +
          '<input id="ct-tool-sop" class="input" value="' + esc(existing ? (existing.sopStep || '') : '') + '" placeholder="e.g., SOP Step 4" />' +
        '</div>' +
      '</div>' +
      '<div class="form-group" style="margin:0;">' +
        '<label class="form-label" for="ct-tool-desc">Purpose / Notes</label>' +
        '<textarea id="ct-tool-desc" class="textarea" rows="2" placeholder="What this tool is used for in the SOP...">' + esc(existing ? (existing.desc || '') : '') + '</textarea>' +
      '</div>' +
      '<label style="display:flex; align-items:center; gap:8px; font-size:12.5px; cursor:pointer;">' +
        '<input id="ct-tool-us-ip" type="checkbox"' + (existing && existing.requiresUsIp ? ' checked' : '') + ' />' +
        '<span>Requires US IP / Dedicated US Browser for US-gated portals</span>' +
      '</label>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>' +
        '<button type="submit" class="btn btn-primary">' + (existing ? 'Save Changes' : 'Add Tool Link') + '</button>' +
      '</div>' +
    '</form>';
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.ClientTools = {
    render: renderClientTools,
    renderToolModalHtml: renderToolModalHtml,
    setClient: function (cl) { ctUi.client = cl || 'All'; ctUi.workflow = 'All'; },
    setWorkflow: function (wf) { ctUi.workflow = wf || 'All'; },
    setSearch: function (q) { ctUi.search = q || ''; },
    togglePinnedOnly: function () { ctUi.pinnedOnly = !ctUi.pinnedOnly; },
    resetFilters: function () { ctUi.client = 'All'; ctUi.workflow = 'All'; ctUi.search = ''; ctUi.pinnedOnly = false; },
    toggleSop: function (groupKey) { if (groupKey) ctUi.expandedSops[groupKey] = !ctUi.expandedSops[groupKey]; },
    togglePin: togglePin,
    isPinned: isPinned,
    resolveToolUrl: resolveToolUrl,
    getUiState: function () { return Object.assign({}, ctUi); }
  };
})(window);
