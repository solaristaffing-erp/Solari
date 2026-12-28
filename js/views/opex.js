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
    viewMode: 'monthly', // 'monthly' | 'yearly'
    category: 'All',
    cycleFilter: 'All',
    paymentFilter: 'All',
    search: ''
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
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
    return '₱' + Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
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

  function isDueSoon(nextDueDate, days) {
    if (!nextDueDate || !/^\d{4}-\d{2}-\d{2}$/.test(nextDueDate)) return false;
    var dueMs = Date.parse(nextDueDate + 'T00:00:00Z');
    var nowMs = Solari.Time && Solari.Time.now ? Solari.Time.now() : Date.now();
    var diffDays = (dueMs - nowMs) / 86400000;
    return diffDays >= -1 && diffDays <= (days || 30);
  }

  function getStatusClass(status) {
    if (status === 'Active') return 'status-in';
    if (status === 'Usage-Based') return 'status-break';
    if (status === 'Paused' || status === 'Cancelled') return 'status-late';
    return 'status-out';
  }

  function render(state) {
    var items = Array.isArray(state.opexSubscriptions) ? state.opexSubscriptions.slice() : [];
    var fxRate = Number(state.usdToPhpRate) || 56.5;
    var isYearlyView = ui.viewMode === 'yearly';
    var canEdit = Boolean(Solari.Store && (Solari.Store.isManagerOrUp() || Solari.Store.hasPermission('view_billables')));

    var activeItems = items.filter(function (x) {
      return x && x.status !== 'Cancelled' && x.status !== 'Paused';
    });

    var totalMonthlyUsd = 0;
    var totalYearlyUsd = 0;
    var dueSoonCount = 0;
    var dueSoonUsd = 0;
    var paidCount = 0;
    var freeCount = 0;

    activeItems.forEach(function (it) {
      var norm = getNormalizedAmounts(it);
      var mUsd = toUsd(norm.monthly, it.currency, fxRate);
      var yUsd = toUsd(norm.yearly, it.currency, fxRate);
      totalMonthlyUsd += mUsd;
      totalYearlyUsd += yUsd;
      if (mUsd > 0 || yUsd > 0) {
        paidCount++;
      } else {
        freeCount++;
      }
      if (isDueSoon(it.nextDueDate, 30) && (mUsd > 0 || yUsd > 0)) {
        dueSoonCount++;
        dueSoonUsd += toUsd(it.billingCycle === 'yearly' ? norm.yearly : norm.monthly, it.currency, fxRate);
      }
    });

    // Live Team Payroll & Internet Stipends Reference
    var activeEmps = (state.employees || []).filter(function (e) {
      return e && String(e.status || 'Active').toLowerCase() === 'active';
    });
    var payrollMonthlyPhp = activeEmps.reduce(function (s, e) { return s + Number(e.monthlyCompensation || 0); }, 0);
    var stipendMonthlyPhp = activeEmps.reduce(function (s, e) { return s + Number(e.internetStipendAmount || 0); }, 0);
    var teamMonthlyPhp = payrollMonthlyPhp + stipendMonthlyPhp;
    var opexRunRateUsd = isYearlyView ? totalYearlyUsd : totalMonthlyUsd;
    var opexRunRatePhp = opexRunRateUsd * fxRate;
    var combinedBurnPhp = opexRunRatePhp + (isYearlyView ? teamMonthlyPhp * 12 : teamMonthlyPhp);
    var combinedBurnUsd = combinedBurnPhp / fxRate;

    var q = String(ui.search || '').trim().toLowerCase();
    var filtered = items.filter(function (it) {
      if (!it) return false;
      if (ui.category !== 'All' && it.category !== ui.category) return false;
      if (ui.cycleFilter !== 'All' && it.billingCycle !== ui.cycleFilter) return false;
      if (ui.paymentFilter !== 'All' && it.paymentMethod !== ui.paymentFilter) return false;
      if (q) {
        var hay = [it.name, it.vendor, it.category, it.purpose, it.paymentMethod, it.paymentAccount, it.notes].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    }).sort(function (a, b) {
      var aAmt = toUsd(getNormalizedAmounts(a).monthly, a.currency, fxRate);
      var bAmt = toUsd(getNormalizedAmounts(b).monthly, b.currency, fxRate);
      if (aAmt !== bAmt) return bAmt - aAmt;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

    var categoryPillsHtml = CATEGORIES.map(function (cat) {
      var activeCls = ui.category === cat ? ' active' : '';
      return '<button type="button" class="am-tab' + activeCls + '" data-action="opex-filter-cat" data-category="' + esc(cat) + '">' + esc(cat) + '</button>';
    }).join('');

    var paymentFilterOpts = '<option value="All">All Payment Methods</option>' + PAYMENT_METHODS.map(function (pm) {
      return '<option value="' + esc(pm) + '"' + (ui.paymentFilter === pm ? ' selected' : '') + '>' + esc(pm) + '</option>';
    }).join('');

    var rowsHtml = filtered.map(function (it) {
      var norm = getNormalizedAmounts(it);
      var isYr = it.billingCycle === 'yearly';
      var activeAmt = isYr ? norm.yearly : norm.monthly;
      var equivAmt = isYearlyView ? norm.yearly : norm.monthly;
      var equivUsd = toUsd(equivAmt, it.currency, fxRate);
      var equivPhp = equivUsd * fxRate;
      var soon7 = isDueSoon(it.nextDueDate, 7) && activeAmt > 0;
      var soon30 = isDueSoon(it.nextDueDate, 30) && activeAmt > 0;
      var dayLabel = it.billingDay ? ('Day ' + it.billingDay) : '—';
      var timeLabel = it.billingTime ? (it.billingTime + ' ' + (it.billingTimezone || 'Asia/Manila').replace('America/Los_Angeles', 'PT').replace('Asia/Manila', 'PHT').replace('Europe/Berlin', 'CET')) : '';

      return '<tr>' +
        '<td style="min-width:250px;">' +
          '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
            '<strong style="font-size:13px;">' + esc(it.name) + '</strong>' +
            '<span class="status-pill ' + getStatusClass(it.status) + '" style="font-size:10px; padding:1px 6px;">' + esc(it.status) + '</span>' +
          '</div>' +
          '<div style="font-size:11.5px; color:var(--text-secondary); margin-top:2px;">' +
            '<span style="font-weight:600;">' + esc(it.vendor || '—') + '</span> · ' + esc(it.category) +
          '</div>' +
          (it.purpose ? '<div style="font-size:11px; color:var(--text-muted); margin-top:2px; max-width:340px;">' + esc(it.purpose) + '</div>' : '') +
        '</td>' +
        '<td style="white-space:nowrap;">' +
          '<div style="display:inline-flex; border:1px solid var(--border); border-radius:8px; overflow:hidden; background:var(--surface-subtle);">' +
            '<button type="button" class="btn-xs" style="border:0; padding:4px 9px; font-weight:600; cursor:pointer;' +
              (!isYr ? ' background:var(--accent); color:#fff;' : ' background:transparent; color:var(--text-secondary);') + '"' +
              ' data-action="opex-toggle-cycle" data-opex-id="' + esc(it.id) + '" data-cycle="monthly"' + (canEdit ? '' : ' disabled') + '>Monthly</button>' +
            '<button type="button" class="btn-xs" style="border:0; padding:4px 9px; font-weight:600; cursor:pointer;' +
              (isYr ? ' background:var(--accent); color:#fff;' : ' background:transparent; color:var(--text-secondary);') + '"' +
              ' data-action="opex-toggle-cycle" data-opex-id="' + esc(it.id) + '" data-cycle="yearly"' + (canEdit ? '' : ' disabled') + '>Yearly</button>' +
          '</div>' +
        '</td>' +
        '<td class="tabular" style="white-space:nowrap;">' +
          '<div style="font-weight:700; font-size:13px; color:' + (activeAmt > 0 ? 'var(--text)' : 'var(--text-muted)') + ';">' +
            esc(formatMoney(activeAmt, it.currency)) + '<span style="font-weight:500; font-size:11px; color:var(--text-muted);">/' + (isYr ? 'yr' : 'mo') + '</span>' +
          '</div>' +
          '<div style="font-size:11px; color:var(--text-secondary);">' +
            (isYearlyView ? 'Annual: ' : 'Mo. eq: ') + esc(formatUsd(equivUsd)) + (equivUsd > 0 ? (' · ' + esc(formatPhp(equivPhp))) : '') +
          '</div>' +
        '</td>' +
        '<td style="white-space:nowrap;">' +
          '<div class="tabular" style="font-size:12.5px; font-weight:600;' + (soon7 ? ' color:#b45309;' : '') + '">' +
            (it.nextDueDate ? esc(it.nextDueDate) : '<span class="muted">No due date</span>') +
            (soon7 ? ' <span class="status-pill status-break" style="font-size:9.5px; padding:1px 5px;">Due Soon</span>' : (soon30 ? ' <span class="status-pill status-billable" style="font-size:9.5px; padding:1px 5px;">&lt;30d</span>' : '')) +
          '</div>' +
          '<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">' +
            esc(dayLabel) + (timeLabel ? (' · <strong>' + esc(timeLabel) + '</strong>') : '') +
          '</div>' +
          '<div style="font-size:10.5px; margin-top:2px; color:' + (it.autoRenew ? 'var(--emerald)' : 'var(--text-secondary)') + ';">' +
            (it.autoRenew ? '↻ Auto-Renew' : '✋ Manual Pay') +
          '</div>' +
        '</td>' +
        '<td style="min-width:170px;">' +
          '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
            '<span class="status-pill status-out" style="font-size:11px;">' + esc(it.paymentMethod) + '</span>' +
            (canEdit
              ? '<button type="button" class="btn btn-secondary btn-xs" style="padding:2px 7px;" data-action="opex-change-payment" data-opex-id="' + esc(it.id) + '" title="Change payment method or account">💳 Change</button>'
              : '') +
          '</div>' +
          (it.paymentAccount ? '<div style="font-size:11px; color:var(--text-muted); margin-top:3px;">' + esc(it.paymentAccount) + '</div>' : '') +
        '</td>' +
        '<td style="white-space:nowrap;">' +
          (canEdit
            ? '<button type="button" class="btn btn-secondary btn-xs" data-action="opex-edit" data-opex-id="' + esc(it.id) + '">Edit</button> ' +
              '<button type="button" class="btn btn-danger btn-xs" data-action="opex-delete" data-opex-id="' + esc(it.id) + '">Delete</button>'
            : '<span class="muted" style="font-size:11.5px;">View Only</span>') +
        '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Operating Expenses (OpEx) · Payables &amp; Subscriptions</h1>' +
          '<p class="page-subtitle">Infrastructure, AI subscriptions, billing schedules, and payment methods (FX rate: <strong>₱' + esc(fxRate.toFixed(2)) + ' / $1</strong>)</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
          '<div class="am-tabs" role="tablist" aria-label="OpEx Run-Rate View">' +
            '<button type="button" class="am-tab' + (!isYearlyView ? ' active' : '') + '" data-action="opex-view-mode" data-mode="monthly">Monthly View</button>' +
            '<button type="button" class="am-tab' + (isYearlyView ? ' active' : '') + '" data-action="opex-view-mode" data-mode="yearly">Yearly View</button>' +
          '</div>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="opex-export-csv">⬇ Export CSV</button>' +
          (canEdit ? '<button type="button" class="btn btn-primary btn-sm" data-action="opex-open-add">+ Add Payable / Subscription</button>' : '') +
        '</div>' +
      '</div>' +

      '<div class="grid-4" style="margin-bottom:14px;">' +
        '<div class="card kpi-card">' +
          '<div class="kpi-label">Active Tech / SaaS OpEx (' + (isYearlyView ? 'Annual' : 'Monthly') + ')</div>' +
          '<div class="kpi-value tabular">' + esc(formatUsd(opexRunRateUsd)) + '</div>' +
          '<div class="kpi-meta tabular">≈ ' + esc(formatPhp(opexRunRatePhp)) + ' · ' + (isYearlyView ? (esc(formatUsd(totalMonthlyUsd)) + '/mo avg') : (esc(formatUsd(totalYearlyUsd)) + '/yr')) + '</div>' +
        '</div>' +
        '<div class="card kpi-card">' +
          '<div class="kpi-label">Upcoming Renewals (30d)</div>' +
          '<div class="kpi-value tabular">' + esc(formatUsd(dueSoonUsd)) + '</div>' +
          '<div class="kpi-meta">' + dueSoonCount + ' payable(s) due within 30 days</div>' +
        '</div>' +
        '<div class="card kpi-card">' +
          '<div class="kpi-label">Tracked Services</div>' +
          '<div class="kpi-value tabular">' + paidCount + ' Paid · ' + freeCount + ' Free</div>' +
          '<div class="kpi-meta">' + items.length + ' total line items across stack</div>' +
        '</div>' +
        '<div class="card kpi-card">' +
          '<div class="kpi-label">Total Burn (OpEx + Payroll · ' + (isYearlyView ? 'Yr' : 'Mo') + ')</div>' +
          '<div class="kpi-value tabular" style="color:var(--accent);">' + esc(formatPhp(combinedBurnPhp)) + '</div>' +
          '<div class="kpi-meta tabular">≈ ' + esc(formatUsd(combinedBurnUsd)) + ' · ' + activeEmps.length + ' active staff</div>' +
        '</div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:14px; padding:12px 14px; background:var(--surface-subtle);">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; font-size:12.5px;">' +
          '<div><strong>Team Payroll &amp; Stipends Reference (Live from HR Hub):</strong> ' +
            '<span class="tabular">' + esc(formatPhp(payrollMonthlyPhp)) + '/mo salaries + ' + esc(formatPhp(stipendMonthlyPhp)) + '/mo internet stipends = <strong>' + esc(formatPhp(teamMonthlyPhp)) + '/mo</strong></span>' +
          '</div>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="emp-payroll">Open Payroll Run →</button>' +
        '</div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:14px; padding:12px 14px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">' +
          '<div class="am-tabs" style="flex-wrap:wrap;">' + categoryPillsHtml + '</div>' +
          '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
            '<select id="opex-filter-cycle" class="select" style="width:auto; padding:6px 10px; font-size:12.5px;">' +
              '<option value="All"' + (ui.cycleFilter === 'All' ? ' selected' : '') + '>All Cycles</option>' +
              '<option value="monthly"' + (ui.cycleFilter === 'monthly' ? ' selected' : '') + '>Monthly Only</option>' +
              '<option value="yearly"' + (ui.cycleFilter === 'yearly' ? ' selected' : '') + '>Yearly Only</option>' +
            '</select>' +
            '<select id="opex-filter-pay" class="select" style="width:auto; padding:6px 10px; font-size:12.5px;">' + paymentFilterOpts + '</select>' +
            '<input id="opex-search" class="input" type="search" placeholder="Search vendor, service, card..." style="width:220px; padding:6px 10px; font-size:12.5px;" value="' + esc(ui.search) + '" />' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Payables &amp; Subscriptions (' + filtered.length + ')</h2>' +
          '<span style="font-size:12px; color:var(--text-muted);">Toggle <strong>Monthly / Yearly</strong> per item or click <strong>💳 Change</strong> to switch payment method.</span>' +
        '</div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr>' +
              '<th>Service / Vendor</th>' +
              '<th>Billing Cycle</th>' +
              '<th>Amount</th>' +
              '<th>Billing Date &amp; Time</th>' +
              '<th>Payment Method</th>' +
              '<th>Actions</th>' +
            '</tr></thead>' +
            '<tbody>' + (rowsHtml || '<tr><td colspan="6" class="empty-state" style="padding:28px;">No payables or subscriptions match the selected filters.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';
  }

  function exportCsv(state) {
    var items = Array.isArray(state.opexSubscriptions) ? state.opexSubscriptions : [];
    var fxRate = Number(state.usdToPhpRate) || 56.5;
    var header = ['Service', 'Vendor', 'Category', 'Status', 'Billing Cycle', 'Currency', 'Monthly Amount', 'Yearly Amount', 'Monthly Equiv USD', 'Billing Day', 'Billing Time', 'Timezone', 'Next Due Date', 'Auto Renew', 'Payment Method', 'Payment Account', 'Purpose', 'Notes'];
    var escCsv = function (v) {
      var s = String(v == null ? '' : v);
      return /[",\r\n]/.test(s) ? ('"' + s.replace(/"/g, '""') + '"') : s;
    };
    var lines = [header.join(',')];
    items.forEach(function (it) {
      var norm = getNormalizedAmounts(it);
      lines.push([
        it.name, it.vendor, it.category, it.status, it.billingCycle, it.currency,
        norm.monthly.toFixed(2), norm.yearly.toFixed(2), toUsd(norm.monthly, it.currency, fxRate).toFixed(2),
        it.billingDay, it.billingTime, it.billingTimezone, it.nextDueDate, it.autoRenew ? 'Yes' : 'No',
        it.paymentMethod, it.paymentAccount, it.purpose, it.notes
      ].map(escCsv).join(','));
    });
    var blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'solari-opex-subscriptions-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.OpEx = {
    CATEGORIES: CATEGORIES,
    PAYMENT_METHODS: PAYMENT_METHODS,
    STATUS_OPTIONS: STATUS_OPTIONS,
    render: render,
    exportCsv: exportCsv,
    setFilter: function (k, v) { ui[k] = v; },
    getUiState: function () { return Object.assign({}, ui); }
  };
})(window);
