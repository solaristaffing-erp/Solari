(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var CATEGORIES = [
    'All',
    'Infrastructure',
    'AI & Dev Tools',
    'Networking & Proxy',
    'Domains & Email',
    'Auth & SaaS',
    'Operations'
  ];

  var TECH_TYPES = [
    'All',
    'Agentic / AI',
    'Host Server',
    'VPN',
    'Residential Proxy',
    'Domain / DNS',
    'Email & Workspace',
    'Auth / SSO',
    'Database / API',
    'Code & CI/CD',
    'Team Chat & Video',
    'Other'
  ];

  var PAYMENT_METHODS = [
    'Credit / Debit Card',
    'PayPal',
    'Wise',
    'Bank Transfer',
    'GCash',
    'Google Pay',
    'Free Tier',
    'Other'
  ];

  var STATUS_OPTIONS = ['Active', 'Free Tier', 'Usage-Based', 'Paused', 'Cancelled'];

  var ui = {
    activeTab: 'payables', // 'payables' | 'staff' | 'free'
    category: 'All',
    techTypeFilter: 'All',
    cycleFilter: 'All', // 'All' | 'monthly' | 'yearly'
    dueFilter: 'All',   // 'All' | '5' | '30'
    paymentFilter: 'All',
    sortBy: 'due_asc',  // 'due_asc' | 'cost_desc' | 'name_asc'
    search: ''
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function safeUrl(raw) {
    var u = String(raw || '').trim();
    return /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : '';
  }

  function toUsd(amount, currency, usdToPhpRate, eurToUsdRate) {
    var val = Number(amount || 0);
    if (!val || isNaN(val)) return 0;
    var cur = String(currency || 'USD').toUpperCase();
    var fxPhp = Number(usdToPhpRate) || 56.5;
    var fxEur = Number(eurToUsdRate) || 1.08;
    if (cur === 'PHP') return val / fxPhp;
    if (cur === 'EUR') return val * fxEur;
    return val;
  }

  function formatMoney(val, currency) {
    var cur = String(currency || 'USD').toUpperCase();
    var sym = cur === 'PHP' ? '₱' : (cur === 'EUR' ? '€' : '$');
    return sym + Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatUsd(val) {
    return '$' + Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatPhp(val) {
    return '₱' + Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function getNormalizedAmounts(item) {
    var m = Number(item.monthlyAmount || 0);
    var y = Number(item.yearlyAmount || 0);
    if (item.billingCycle === 'yearly') {
      if (!y && m) y = m * 12;
      m = y / 12;
    } else {
      if (!m && y) m = y / 12;
      if (!y && m) y = m * 12;
    }
    return { monthly: m, yearly: y };
  }

  function isPaidExpense(item) {
    if (!item) return false;
    if (item.status === 'Free Tier') return false;
    var norm = getNormalizedAmounts(item);
    return norm.monthly > 0 || norm.yearly > 0;
  }

  function getDaysUntilDue(nextDueDate, tz) {
    if (!nextDueDate || !/^\d{4}-\d{2}-\d{2}$/.test(nextDueDate)) return null;
    var nowMs = (Solari.Time && Solari.Time.now) ? Solari.Time.now() : Date.now();
    var todayKey = (Solari.Time && Solari.Time.getDateKeyInZone)
      ? Solari.Time.getDateKeyInZone(nowMs, tz || 'Asia/Manila')
      : new Date(nowMs).toISOString().slice(0, 10);
    var todayMs = Date.parse(todayKey + 'T00:00:00Z');
    var dueMs = Date.parse(nextDueDate + 'T00:00:00Z');
    return Math.round((dueMs - todayMs) / 86400000);
  }

  function getStatusClass(status) {
    if (status === 'Active') return 'status-in';
    if (status === 'Usage-Based') return 'status-break';
    if (status === 'Paused' || status === 'Cancelled') return 'status-late';
    return 'status-out';
  }

  function isExecutiveEmployee(emp) {
    if (!emp) return false;
    var roles = Array.isArray(emp.roles)
      ? emp.roles.map(function (r) { return String(r || '').trim().toLowerCase(); })
      : [];
    if (roles.indexOf('executive') !== -1 || roles.indexOf('ceo') !== -1) return true;
    var deptLow = String(emp.department || '').trim().toLowerCase();
    if (deptLow === 'executive' || deptLow === 'executives') return true;
    var roleLow = String(emp.role || '').trim().toLowerCase();
    if (/\b(ceo|chief|executive|founder|owner|president|coo|cfo)\b/i.test(roleLow)) return true;
    return false;
  }

  function isNonBillableEmployee(emp) {
    if (!emp || String(emp.status || 'Active').toLowerCase() !== 'active') return false;
    if (emp.isDummy === true) return false;
    var idLow = String(emp.id || '').trim().toLowerCase();
    var codeUp = String(emp.employeeId || '').trim().toUpperCase();
    var emailLow = String(emp.email || '').trim().toLowerCase();
    var nameLow = String(emp.name || '').trim().toLowerCase();
    if (
      idLow === 'emp-mxe10j4y-9mrz' ||
      idLow === 'emp-jaypee' ||
      codeUp === 'EMP-2026-0002' ||
      emailLow === 'zapantajp@gmail.com' ||
      emailLow === 'zapanta.jaypee@gmail.com' ||
      nameLow === 'solari staffing' ||
      nameLow === 'jaypee zapanta'
    ) {
      return false;
    }
    if (isExecutiveEmployee(emp)) return false;
    if (idLow === 'emp-mx6tfyfp-pcun' || emailLow === 'jmansueto@solaristaffing.com') {
      return true;
    }
    var clientLow = String(emp.assignedClient || '').trim().toLowerCase();
    if (clientLow === 'solari' || clientLow === 'solari staffing' || clientLow === 'solari management' || clientLow === 'internal') {
      return true;
    }
    var wfs = Array.isArray(emp.assignedWorkflows) ? emp.assignedWorkflows.filter(Boolean) : [];
    if (wfs.length && Solari.Store && typeof Solari.Store.isSolariManagementWorkflow === 'function') {
      return wfs.every(function (wfId) { return Solari.Store.isSolariManagementWorkflow(wfId); });
    }
    return false;
  }

  function renderTechTypeBadge(techType) {
    var tt = String(techType || 'Other').trim() || 'Other';
    return '<span class="status-pill" style="font-size:11px; font-weight:600; background:var(--sky-soft); color:var(--sky); border:1px solid var(--border);">' + esc(tt) + '</span>';
  }

  function render(state) {
    if (Solari.Store && typeof Solari.Store.autoAdvancePaidOpexDueDates === 'function') {
      Solari.Store.autoAdvancePaidOpexDueDates(state);
    }
    var allItems = Array.isArray(state.opexSubscriptions) ? state.opexSubscriptions.slice() : [];
    var fxRate = Number(state.usdToPhpRate) || 56.5;
    var tz = state.selectedTimezone || 'Asia/Manila';
    var canEdit = Boolean(Solari.Store && (Solari.Store.isManagerOrUp() || Solari.Store.hasPermission('view_billables')));
    var isExec = Boolean(Solari.Store && Solari.Store.isExecutiveOrUp && Solari.Store.isExecutiveOrUp());
    var alertCfg = (Solari.Store && Solari.Store.getOpexAlertConfig)
      ? Solari.Store.getOpexAlertConfig()
      : { enabled: true, daysBeforeDue: 5 };
    var alertDays = Number(alertCfg.daysBeforeDue || 5);

    // Strictly segregate PAID EXPENSES from FREE TIER / ZERO-COST software
    var paidItems = allItems.filter(isPaidExpense);
    var freeItems = allItems.filter(function (x) { return x && !isPaidExpense(x); });

    var activePaid = paidItems.filter(function (x) { return x.status !== 'Cancelled' && x.status !== 'Paused'; });
    var totalMonthlyUsd = 0;
    var totalYearlyUsd = 0;
    var monthlyPayableCount = 0;
    var yearlyPayableCount = 0;
    var dueAlertCount = 0;
    var dueAlertUsd = 0;

    activePaid.forEach(function (it) {
      var norm = getNormalizedAmounts(it);
      var mUsd = toUsd(norm.monthly, it.currency, fxRate);
      var yUsd = toUsd(norm.yearly, it.currency, fxRate);
      totalMonthlyUsd += mUsd;
      totalYearlyUsd += yUsd;
      if (it.billingCycle === 'yearly') yearlyPayableCount++;
      else monthlyPayableCount++;
      var diff = getDaysUntilDue(it.nextDueDate, tz);
      if (diff !== null && diff <= alertDays) {
        dueAlertCount++;
        dueAlertUsd += toUsd(it.billingCycle === 'yearly' ? norm.yearly : norm.monthly, it.currency, fxRate);
      }
    });

    // Non-billable staff payroll ONLY (excludes billable client agents!)
    var nonBillableEmps = (state.employees || []).filter(isNonBillableEmployee);
    var nonBillablePhp = nonBillableEmps.reduce(function (s, e) {
      return s + Number(e.monthlyCompensation || 0) + Number(e.internetStipendAmount || 0);
    }, 0);
    var nonBillableUsd = nonBillablePhp / fxRate;

    var techMonthlyPhp = totalMonthlyUsd * fxRate;
    var combinedMonthlyUsd = totalMonthlyUsd + nonBillableUsd;
    var combinedMonthlyPhp = techMonthlyPhp + nonBillablePhp;

    // Filter paid payables
    var q = String(ui.search || '').trim().toLowerCase();
    var filteredPaid = paidItems.filter(function (it) {
      if (ui.category !== 'All' && it.category !== ui.category) return false;
      if (ui.techTypeFilter !== 'All' && (it.techType || 'Other') !== ui.techTypeFilter) return false;
      if (ui.cycleFilter !== 'All' && it.billingCycle !== ui.cycleFilter) return false;
      if (ui.paymentFilter !== 'All' && it.paymentMethod !== ui.paymentFilter) return false;
      if (ui.dueFilter === '5') {
        var d5 = getDaysUntilDue(it.nextDueDate, tz);
        if (d5 === null || d5 > 5) return false;
      } else if (ui.dueFilter === '30') {
        var d30 = getDaysUntilDue(it.nextDueDate, tz);
        if (d30 === null || d30 > 30) return false;
      }
      if (q) {
        var hay = [it.name, it.vendor, it.category, it.techType, it.purpose, it.paymentMethod, it.paymentAccount, it.notes].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    }).sort(function (a, b) {
      if (ui.sortBy === 'cost_desc') {
        return toUsd(getNormalizedAmounts(b).monthly, b.currency, fxRate) - toUsd(getNormalizedAmounts(a).monthly, a.currency, fxRate);
      }
      if (ui.sortBy === 'name_asc') {
        return String(a.name || '').localeCompare(String(b.name || ''));
      }
      // Default: soonest billing date first (overdue/today at top, undated at bottom)
      var da = getDaysUntilDue(a.nextDueDate, tz);
      var db = getDaysUntilDue(b.nextDueDate, tz);
      if (da === null && db === null) return String(a.name || '').localeCompare(String(b.name || ''));
      if (da === null) return 1;
      if (db === null) return -1;
      if (da !== db) return da - db;
      return String(a.billingTime || '09:00').localeCompare(String(b.billingTime || '09:00'));
    });

    var categoryPillsHtml = CATEGORIES.map(function (cat) {
      return '<button type="button" class="am-tab' + (ui.category === cat ? ' active' : '') + '" data-action="opex-filter-cat" data-category="' + esc(cat) + '">' + esc(cat) + '</button>';
    }).join('');

    var techTypeFilterOpts = '<option value="All">All Tech Types</option>' + TECH_TYPES.filter(function (tt) { return tt !== 'All'; }).map(function (tt) {
      return '<option value="' + esc(tt) + '"' + (ui.techTypeFilter === tt ? ' selected' : '') + '>' + esc(tt) + '</option>';
    }).join('');

    var paymentFilterOpts = '<option value="All">All Payment Methods</option>' + PAYMENT_METHODS.filter(function (pm) { return pm !== 'Free Tier'; }).map(function (pm) {
      return '<option value="' + esc(pm) + '"' + (ui.paymentFilter === pm ? ' selected' : '') + '>' + esc(pm) + '</option>';
    }).join('');

    var rowsHtml = filteredPaid.map(function (it) {
      var norm = getNormalizedAmounts(it);
      var isYr = it.billingCycle === 'yearly';
      var activeAmt = isYr ? norm.yearly : norm.monthly;
      var activeUsd = toUsd(activeAmt, it.currency, fxRate);
      var activePhp = activeUsd * fxRate;
      var moEqUsd = toUsd(norm.monthly, it.currency, fxRate);
      var moEqPhp = moEqUsd * fxRate;
      var diff = getDaysUntilDue(it.nextDueDate, tz);
      var isAlert = diff !== null && diff <= alertDays && it.status !== 'Paused' && it.status !== 'Cancelled';
      var isSoon30 = diff !== null && diff > alertDays && diff <= 30 && it.status !== 'Paused' && it.status !== 'Cancelled';
      var dayLabel = it.billingDay ? ('Day ' + it.billingDay) : '—';
      var tzShort = String(it.billingTimezone || 'Asia/Manila').replace('America/Los_Angeles', 'PT').replace('Asia/Manila', 'PHT').replace('Europe/Berlin', 'CET');
      var timeLabel = it.billingTime ? (it.billingTime + ' ' + tzShort) : '';
      var portalUrl = safeUrl(it.billingUrl);
      var dueBadgeHtml = '';
      if (isAlert) {
        var dueTxt = diff < 0 ? ('Overdue ' + Math.abs(diff) + 'd') : (diff === 0 ? 'Due Today' : ('Due in ' + diff + 'd'));
        dueBadgeHtml = ' <span class="status-pill ' + (diff <= 0 ? 'status-late' : 'status-break') + '" style="font-size:10px; padding:1px 6px;">' + esc(dueTxt) + '</span>';
      } else if (isSoon30) {
        dueBadgeHtml = ' <span class="status-pill status-billable" style="font-size:10px; padding:1px 6px;">In ' + diff + 'd</span>';
      }

      return '<tr' + (isAlert ? ' style="background:var(--amber-soft);"' : '') + '>' +
        '<td style="min-width:220px;">' +
          '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
            '<strong style="font-size:13px; color:var(--text);">' + esc(it.name) + '</strong>' +
            '<span class="status-pill ' + getStatusClass(it.status) + '" style="font-size:10px; padding:1px 6px;">' + esc(it.status) + '</span>' +
          '</div>' +
          '<div style="font-size:11.5px; color:var(--text-secondary); margin-top:2px;">' +
            '<span style="font-weight:600;">' + esc(it.vendor || '—') + '</span> · ' + esc(it.category) +
          '</div>' +
          (it.purpose ? '<div style="font-size:11px; color:var(--text-muted); margin-top:2px; max-width:300px;">' + esc(it.purpose) + '</div>' : '') +
        '</td>' +
        '<td style="white-space:nowrap;">' + renderTechTypeBadge(it.techType) + '</td>' +
        '<td style="white-space:nowrap;">' +
          '<span class="status-pill" style="font-size:11px; font-weight:700; ' +
            (isYr
              ? 'background:var(--violet-soft); color:var(--violet); border:1px solid var(--violet-border);'
              : 'background:var(--primary-soft); color:var(--primary); border:1px solid var(--border-strong);') + '">' +
            (isYr ? 'Yearly' : 'Monthly') +
          '</span>' +
        '</td>' +
        '<td class="tabular" style="white-space:nowrap;">' +
          '<div style="font-weight:700; font-size:13px; color:var(--text);">' +
            esc(formatUsd(activeUsd)) + '<span style="font-weight:500; font-size:11px; color:var(--text-muted);">/' + (isYr ? 'yr' : 'mo') + '</span>' +
          '</div>' +
          '<div style="font-weight:600; font-size:12px; color:var(--text-secondary);">' +
            esc(formatPhp(activePhp)) + '<span style="font-weight:400; font-size:10.5px; color:var(--text-muted);">/' + (isYr ? 'yr' : 'mo') + '</span>' +
          '</div>' +
          (isYr
            ? '<div style="font-size:10.5px; color:var(--text-muted);">Mo. eq: ' + esc(formatUsd(moEqUsd)) + ' · ' + esc(formatPhp(moEqPhp)) + '</div>'
            : '') +
          (String(it.currency || 'USD').toUpperCase() !== 'USD'
            ? '<div style="font-size:10.5px; color:var(--text-muted);">Billed: ' + esc(formatMoney(activeAmt, it.currency)) + '</div>'
            : '') +
        '</td>' +
        '<td style="white-space:nowrap;">' +
          '<div class="tabular" style="font-size:12.5px; font-weight:700; color:var(--text);">' +
            (it.nextDueDate ? esc(it.nextDueDate) : '<span class="muted">No date</span>') +
            dueBadgeHtml +
          '</div>' +
          '<div style="font-size:11px; color:var(--text-secondary); margin-top:2px;">' +
            esc(dayLabel) + (timeLabel ? (' · <strong>' + esc(timeLabel) + '</strong>') : '') +
          '</div>' +
          '<div style="font-size:10.5px; margin-top:2px; color:' + (it.autoRenew ? 'var(--emerald)' : 'var(--text-muted)') + ';">' +
            (it.autoRenew ? '↻ Auto-Renew' : '✋ Manual Pay') +
          '</div>' +
          (it.lastPaidDate
            ? '<div style="font-size:10px; color:var(--emerald); margin-top:2px;">✓ Last paid: ' + esc(it.lastPaidDate) + (it.lastPaidMode === 'auto-renew' ? ' (Auto)' : ' (Manual)') + '</div>'
            : '') +
        '</td>' +
        '<td style="min-width:175px;">' +
          '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
            '<span class="status-pill status-out" style="font-size:11px;">' + esc(it.paymentMethod) + '</span>' +
            (canEdit
              ? '<button type="button" class="btn btn-secondary btn-xs" style="padding:2px 7px;" data-action="opex-change-payment" data-opex-id="' + esc(it.id) + '" title="Edit payment method, account, or billing portal URL">✎ Edit</button>'
              : '') +
          '</div>' +
          (it.paymentAccount ? '<div style="font-size:11px; color:var(--text-muted); margin-top:3px;">' + esc(it.paymentAccount) + '</div>' : '') +
          (portalUrl
            ? '<a href="' + esc(portalUrl) + '" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:3px; margin-top:4px; font-size:11.5px; font-weight:600; color:var(--primary); text-decoration:none;">Change on Vendor Portal ↗</a>'
            : (canEdit ? '<div style="font-size:10.5px; color:var(--text-muted); margin-top:3px;">Add billing portal URL in Edit</div>' : '')) +
        '</td>' +
        '<td style="white-space:nowrap;">' +
          (canEdit
            ? '<div style="display:flex; flex-direction:column; gap:4px; align-items:flex-start;">' +
                '<button type="button" class="btn btn-emerald btn-xs" data-action="opex-mark-paid" data-opex-id="' + esc(it.id) + '" title="Record payment &amp; auto-advance next due date">✓ Mark Paid</button>' +
                '<div style="display:flex; gap:4px;">' +
                  '<button type="button" class="btn btn-secondary btn-xs" data-action="opex-edit" data-opex-id="' + esc(it.id) + '">Edit</button>' +
                  '<button type="button" class="btn btn-danger btn-xs" data-action="opex-delete" data-opex-id="' + esc(it.id) + '">Delete</button>' +
                '</div>' +
              '</div>'
            : '<span class="muted" style="font-size:11.5px;">View Only</span>') +
        '</td>' +
      '</tr>';
    }).join('');

    var nonBillableRowsHtml = nonBillableEmps.map(function (emp) {
      var salPhp = Number(emp.monthlyCompensation || 0);
      var stpPhp = Number(emp.internetStipendAmount || 0);
      var totPhp = salPhp + stpPhp;
      var totUsd = totPhp / fxRate;
      return '<tr>' +
        '<td><strong>' + esc(emp.name) + '</strong><div style="font-size:11px; color:var(--text-muted);">' + esc(emp.role || 'Internal') + ' · ' + esc(emp.assignedClient || 'Solari Staffing') + '</div></td>' +
        '<td class="tabular">' + esc(formatPhp(salPhp)) + '</td>' +
        '<td class="tabular">' + esc(formatPhp(stpPhp)) + '</td>' +
        '<td class="tabular"><strong>' + esc(formatPhp(totPhp)) + '</strong></td>' +
        '<td class="tabular"><strong>' + esc(formatUsd(totUsd)) + '</strong></td>' +
      '</tr>';
    }).join('');

    var freeRowsHtml = freeItems.map(function (it) {
      var portalUrl = safeUrl(it.billingUrl);
      return '<tr>' +
        '<td><strong>' + esc(it.name) + '</strong><div style="font-size:11px; color:var(--text-muted);">' + esc(it.vendor || '—') + ' · ' + esc(it.category) + '</div></td>' +
        '<td style="white-space:nowrap;">' + renderTechTypeBadge(it.techType) + '</td>' +
        '<td style="font-size:12px; color:var(--text-secondary);">' + esc(it.purpose || it.notes || '—') + '</td>' +
        '<td><span class="status-pill status-out" style="font-size:10.5px;">' + esc(it.paymentAccount || 'Free Tier') + '</span></td>' +
        '<td style="white-space:nowrap;">' +
          (portalUrl ? '<a href="' + esc(portalUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs" style="margin-right:4px;">Portal ↗</a>' : '') +
          (canEdit ? '<button type="button" class="btn btn-secondary btn-xs" data-action="opex-edit" data-opex-id="' + esc(it.id) + '">Edit</button>' : '') +
        '</td>' +
      '</tr>';
    }).join('');

    var execAlertCardHtml = isExec
      ? '<form id="form-opex-alert-cfg" class="card" style="margin-bottom:14px; padding:12px 16px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">' +
            '<div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">' +
              '<strong>🔔 Executive Billing Alert</strong>' +
              '<span class="status-pill ' + (alertCfg.enabled ? (dueAlertCount > 0 ? 'status-break' : 'status-in') : 'status-out') + '" style="font-size:11px;">' +
                (alertCfg.enabled ? (dueAlertCount + ' due within ' + alertDays + 'd') : 'Alerts Paused') +
              '</span>' +
              '<label style="display:flex; align-items:center; gap:6px; font-size:12.5px; cursor:pointer; color:var(--text-secondary);">' +
                '<input id="opx-alert-enabled" type="checkbox"' + (alertCfg.enabled ? ' checked' : '') + ' />' +
                '<span>Alert Executives &amp; up</span>' +
              '</label>' +
            '</div>' +
            '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
              '<label style="display:flex; align-items:center; gap:6px; font-size:12.5px; color:var(--text-secondary);">' +
                '<span>Days before due:</span>' +
                '<input id="opx-alert-days" class="input tabular" type="number" min="1" max="30" step="1" style="width:68px; padding:5px 8px;" value="' + esc(alertDays) + '" />' +
              '</label>' +
              '<button type="submit" class="btn btn-primary btn-xs">Save Alert Rule</button>' +
            '</div>' +
          '</div>' +
        '</form>'
      : '';

    var sectionTabsHtml =
      '<div class="am-tabs" role="tablist" aria-label="OpEx Sections" style="margin-bottom:14px;">' +
        '<button type="button" class="am-tab' + (ui.activeTab === 'payables' ? ' active' : '') + '" data-action="opex-tab" data-tab="payables">💳 Payables (' + paidItems.length + ')</button>' +
        '<button type="button" class="am-tab' + (ui.activeTab === 'staff' ? ' active' : '') + '" data-action="opex-tab" data-tab="staff">👥 Non-Billable Staff (' + nonBillableEmps.length + ')</button>' +
        '<button type="button" class="am-tab' + (ui.activeTab === 'free' ? ' active' : '') + '" data-action="opex-tab" data-tab="free">🆓 Free Tiers (' + freeItems.length + ')</button>' +
      '</div>';

    var activePanelHtml = '';
    if (ui.activeTab === 'staff') {
      activePanelHtml =
        '<div class="card">' +
          '<div class="card-header">' +
            '<h2 class="card-title">Non-Billable Staff Payroll OpEx (' + nonBillableEmps.length + ')</h2>' +
            '<span style="font-size:12px; color:var(--text-muted);">Internal non-executive staff only — billable agents &amp; executives are excluded.</span>' +
          '</div>' +
          '<div class="table-wrap">' +
            '<table>' +
              '<thead><tr><th>Employee</th><th>Monthly Salary (PHP)</th><th>Internet Stipend (PHP)</th><th>Total (PHP)</th><th>Total (USD)</th></tr></thead>' +
              '<tbody>' +
                (nonBillableRowsHtml || '<tr><td colspan="5" class="empty-state" style="padding:24px;">No non-billable active staff found.</td></tr>') +
                (nonBillableEmps.length
                  ? '<tr style="background:var(--surface-subtle); font-weight:700;"><td colspan="3">Non-Billable Staff Monthly Total</td><td class="tabular">' + esc(formatPhp(nonBillablePhp)) + '</td><td class="tabular">' + esc(formatUsd(nonBillableUsd)) + '</td></tr>'
                  : '') +
              '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>';
    } else if (ui.activeTab === 'free') {
      activePanelHtml =
        '<div class="card">' +
          '<div class="card-header">' +
            '<h2 class="card-title">Free Tier &amp; Zero-Cost Software (' + freeItems.length + ')</h2>' +
            '<span style="font-size:12px; color:var(--text-muted);">Segregated from OpEx payables ($0.00 / client-hosted / open-source).</span>' +
          '</div>' +
          '<div class="table-wrap">' +
            '<table>' +
              '<thead><tr><th>Software / Service</th><th>Tech Type</th><th>Purpose</th><th>Tier / Hosting</th><th>Links</th></tr></thead>' +
              '<tbody>' + (freeRowsHtml || '<tr><td colspan="5" class="empty-state" style="padding:24px;">No free-tier items tracked.</td></tr>') + '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>';
    } else {
      activePanelHtml =
        '<div class="card" style="margin-bottom:14px; padding:12px 14px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:10px;">' +
            '<div class="am-tabs" role="tablist" aria-label="Filter by Billing Cycle">' +
              '<button type="button" class="am-tab' + (ui.cycleFilter === 'All' ? ' active' : '') + '" data-action="opex-filter-cycle-tab" data-cycle="All">All Payables (' + paidItems.length + ')</button>' +
              '<button type="button" class="am-tab' + (ui.cycleFilter === 'monthly' ? ' active' : '') + '" data-action="opex-filter-cycle-tab" data-cycle="monthly">Monthly (' + monthlyPayableCount + ')</button>' +
              '<button type="button" class="am-tab' + (ui.cycleFilter === 'yearly' ? ' active' : '') + '" data-action="opex-filter-cycle-tab" data-cycle="yearly">Yearly (' + yearlyPayableCount + ')</button>' +
            '</div>' +
            '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
              '<select id="opex-filter-tech" class="select" style="width:auto; padding:6px 10px; font-size:12.5px;">' + techTypeFilterOpts + '</select>' +
              '<select id="opex-sort" class="select" style="width:auto; padding:6px 10px; font-size:12.5px;">' +
                '<option value="due_asc"' + (ui.sortBy === 'due_asc' ? ' selected' : '') + '>Sort: Due Soonest First</option>' +
                '<option value="cost_desc"' + (ui.sortBy === 'cost_desc' ? ' selected' : '') + '>Sort: Highest Cost</option>' +
                '<option value="name_asc"' + (ui.sortBy === 'name_asc' ? ' selected' : '') + '>Sort: Name A–Z</option>' +
              '</select>' +
              '<select id="opex-filter-due" class="select" style="width:auto; padding:6px 10px; font-size:12.5px;">' +
                '<option value="All"' + (ui.dueFilter === 'All' ? ' selected' : '') + '>All Due Dates</option>' +
                '<option value="5"' + (ui.dueFilter === '5' ? ' selected' : '') + '>Due in ≤ 5 Days</option>' +
                '<option value="30"' + (ui.dueFilter === '30' ? ' selected' : '') + '>Due in ≤ 30 Days</option>' +
              '</select>' +
              '<select id="opex-filter-pay" class="select" style="width:auto; padding:6px 10px; font-size:12.5px;">' + paymentFilterOpts + '</select>' +
              '<input id="opex-search" class="input" type="search" placeholder="Search vendor, tech type..." style="width:190px; padding:6px 10px; font-size:12.5px;" value="' + esc(ui.search) + '" />' +
            '</div>' +
          '</div>' +
          '<div class="am-tabs" style="flex-wrap:wrap;">' + categoryPillsHtml + '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header">' +
            '<h2 class="card-title">Paid Payables &amp; Active Expenses (' + filteredPaid.length + ')</h2>' +
            '<span style="font-size:12px; color:var(--text-muted);">Auto-Renew bills automatically roll forward once past due; Manual Pay bills advance when you click <strong>✓ Mark Paid</strong>.</span>' +
          '</div>' +
          '<div class="table-wrap">' +
            '<table>' +
              '<thead><tr>' +
                '<th>Service / Vendor</th>' +
                '<th>Tech Type</th>' +
                '<th>Cycle</th>' +
                '<th>Amount (USD / PHP)</th>' +
                '<th>Billing Date &amp; Time</th>' +
                '<th>Payment Method &amp; Link</th>' +
                '<th>Actions</th>' +
              '</tr></thead>' +
              '<tbody>' + (rowsHtml || '<tr><td colspan="7" class="empty-state" style="padding:28px;">No paid payables match the selected filters.</td></tr>') + '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>';
    }

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">HRIS · OpEx &amp; Payables</h1>' +
          '<p class="page-subtitle">Paid expenses, non-billable staff overhead &amp; billing alerts (FX rate: <strong>₱' + esc(fxRate.toFixed(2)) + ' = $1.00 USD</strong>)</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="opex-export-csv">⬇ Export CSV</button>' +
          (canEdit ? '<button type="button" class="btn btn-primary btn-sm" data-action="opex-open-add">+ Add Payable</button>' : '') +
        '</div>' +
      '</div>' +

      execAlertCardHtml +

      '<div class="grid-4" style="margin-bottom:14px;">' +
        '<div class="card kpi-card">' +
          '<div class="kpi-label">Paid Tech / SaaS Payables (Mo.)</div>' +
          '<div class="kpi-value tabular">' + esc(formatUsd(totalMonthlyUsd)) + '</div>' +
          '<div class="kpi-meta tabular"><strong>' + esc(formatPhp(techMonthlyPhp)) + '</strong> / mo · ' + esc(formatUsd(totalYearlyUsd)) + '/yr</div>' +
        '</div>' +
        '<div class="card kpi-card">' +
          '<div class="kpi-label">Non-Billable Staff OpEx (Mo.)</div>' +
          '<div class="kpi-value tabular">' + esc(formatUsd(nonBillableUsd)) + '</div>' +
          '<div class="kpi-meta tabular"><strong>' + esc(formatPhp(nonBillablePhp)) + '</strong> / mo · ' + nonBillableEmps.length + ' non-exec staff</div>' +
        '</div>' +
        '<div class="card kpi-card">' +
          '<div class="kpi-label">Total Monthly OpEx (Tech + Non-Billable)</div>' +
          '<div class="kpi-value tabular" style="color:var(--primary);">' + esc(formatUsd(combinedMonthlyUsd)) + '</div>' +
          '<div class="kpi-meta tabular"><strong>' + esc(formatPhp(combinedMonthlyPhp)) + '</strong> / mo · excl. billable agents &amp; executives</div>' +
        '</div>' +
        '<div class="card kpi-card">' +
          '<div class="kpi-label">Due in ≤ ' + alertDays + ' Days</div>' +
          '<div class="kpi-value tabular" style="color:' + (dueAlertCount > 0 ? 'var(--amber)' : 'var(--emerald)') + ';">' + esc(formatUsd(dueAlertUsd)) + '</div>' +
          '<div class="kpi-meta tabular"><strong>' + esc(formatPhp(dueAlertUsd * fxRate)) + '</strong> · ' + dueAlertCount + ' payable(s) due soon</div>' +
        '</div>' +
      '</div>' +

      sectionTabsHtml +
      activePanelHtml;
  }

  function exportCsv(state) {
    var items = (Array.isArray(state.opexSubscriptions) ? state.opexSubscriptions : []).filter(isPaidExpense);
    var fxRate = Number(state.usdToPhpRate) || 56.5;
    var header = ['Service', 'Vendor', 'Category', 'Tech Type', 'Status', 'Billing Cycle', 'Currency', 'Monthly Amount', 'Yearly Amount', 'Monthly Eq USD', 'Monthly Eq PHP', 'Billing Day', 'Billing Time', 'Timezone', 'Next Due Date', 'Last Paid Date', 'Last Paid Mode', 'Auto Renew', 'Payment Method', 'Payment Account', 'Billing Portal URL', 'Purpose', 'Notes'];
    var escCsv = function (v) {
      var s = String(v == null ? '' : v);
      return /[",\r\n]/.test(s) ? ('"' + s.replace(/"/g, '""') + '"') : s;
    };
    var lines = [header.join(',')];
    items.forEach(function (it) {
      var norm = getNormalizedAmounts(it);
      var mUsd = toUsd(norm.monthly, it.currency, fxRate);
      lines.push([
        it.name, it.vendor, it.category, it.techType || 'Other', it.status, it.billingCycle, it.currency,
        norm.monthly.toFixed(2), norm.yearly.toFixed(2), mUsd.toFixed(2), (mUsd * fxRate).toFixed(2),
        it.billingDay, it.billingTime, it.billingTimezone, it.nextDueDate, it.lastPaidDate || '', it.lastPaidMode || '',
        it.autoRenew ? 'Yes' : 'No',
        it.paymentMethod, it.paymentAccount, it.billingUrl || '', it.purpose, it.notes
      ].map(escCsv).join(','));
    });
    var blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'solari-opex-payables-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.OpEx = {
    CATEGORIES: CATEGORIES,
    TECH_TYPES: TECH_TYPES,
    PAYMENT_METHODS: PAYMENT_METHODS,
    STATUS_OPTIONS: STATUS_OPTIONS,
    isPaidExpense: isPaidExpense,
    isNonBillableEmployee: isNonBillableEmployee,
    render: render,
    exportCsv: exportCsv,
    setFilter: function (k, v) { ui[k] = v; },
    getUiState: function () { return Object.assign({}, ui); }
  };
})(window);
