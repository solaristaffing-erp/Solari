(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var clockOffsetMs = 0;

  function now() {
    return Date.now() + clockOffsetMs;
  }

  function setClockOffsetMs(ms) {
    clockOffsetMs = Number(ms) || 0;
  }

  function getClockOffsetMs() {
    return clockOffsetMs;
  }

  function normalizeTimeZone(timeZone) {
    var raw = String(timeZone || '').trim();
    if (!raw) return 'America/Los_Angeles';
    var low = raw.toLowerCase();
    var aliasMap = {
      'pacific': 'America/Los_Angeles',
      'pt': 'America/Los_Angeles',
      'pst': 'America/Los_Angeles',
      'pdt': 'America/Los_Angeles',
      'us/pacific': 'America/Los_Angeles',
      'eastern': 'America/New_York',
      'et': 'America/New_York',
      'est': 'America/New_York',
      'edt': 'America/New_York',
      'us/eastern': 'America/New_York',
      'central': 'America/Chicago',
      'ct': 'America/Chicago',
      'cst': 'America/Chicago',
      'cdt': 'America/Chicago',
      'us/central': 'America/Chicago',
      'mountain': 'America/Denver',
      'mt': 'America/Denver',
      'mst': 'America/Denver',
      'mdt': 'America/Denver',
      'us/mountain': 'America/Denver',
      'manila': 'Asia/Manila',
      'pht': 'Asia/Manila',
      'philippine': 'Asia/Manila',
      'philippines': 'Asia/Manila',
      'ph': 'Asia/Manila',
      'utc': 'UTC',
      'gmt': 'UTC'
    };
    var cand = aliasMap[low] || raw;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: cand });
      return cand;
    } catch (e) {
      return 'America/Los_Angeles';
    }
  }

  function getDateKeyInZone(ms, timeZone) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: normalizeTimeZone(timeZone),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(ms));
  }

  function shiftDateKey(dateKey, deltaDays) {
    var parts = dateKey.split('-').map(Number);
    var utcNoon = Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays, 12, 0, 0);
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(utcNoon));
  }

  function getPreviousDayKey(timeZone, refMs) {
    var todayKey = getDateKeyInZone(refMs || now(), timeZone);
    return shiftDateKey(todayKey, -1);
  }

  function formatTimeInZone(ms, timeZone, includeSeconds) {
    if (ms === undefined || ms === null || ms === '') return '—';
    var num = typeof ms === 'number' ? ms : Number(ms);
    var d = new Date(Number.isFinite(num) ? num : ms);
    if (!Number.isFinite(d.getTime())) return '—';
    return new Intl.DateTimeFormat('en-US', {
      timeZone: normalizeTimeZone(timeZone),
      hour: '2-digit',
      minute: '2-digit',
      second: includeSeconds ? '2-digit' : undefined,
      hour12: true
    }).format(d);
  }

  function formatDateInZone(ms, timeZone) {
    if (ms === undefined || ms === null || ms === '') return '—';
    var num = typeof ms === 'number' ? ms : Number(ms);
    var d = new Date(Number.isFinite(num) ? num : ms);
    if (!Number.isFinite(d.getTime())) return '—';
    return new Intl.DateTimeFormat('en-US', {
      timeZone: normalizeTimeZone(timeZone),
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }).format(d);
  }

  function formatDateKeyReadable(dateKey) {
    var parts = dateKey.split('-').map(Number);
    var utcNoon = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }).format(utcNoon);
  }

  function getZoneOffsetLabel(ms, timeZone) {
    try {
      var parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timeZone,
        timeZoneName: 'shortOffset'
      }).formatToParts(new Date(ms));
      var tzPart = parts.find(function (p) { return p.type === 'timeZoneName'; });
      return tzPart ? tzPart.value : timeZone;
    } catch (e) {
      return timeZone;
    }
  }

  function getMinutesSinceMidnightInZone(ms, timeZone) {
    var parts = new Intl.DateTimeFormat('en-US', {
      timeZone: normalizeTimeZone(timeZone),
      hour12: false,
      hour: '2-digit',
      minute: '2-digit'
    }).formatToParts(new Date(ms));
    var map = {};
    parts.forEach(function (p) { map[p.type] = p.value; });
    var h = Number(map.hour) === 24 ? 0 : Number(map.hour);
    return h * 60 + Number(map.minute);
  }

  function formatDuration(ms, includeSeconds) {
    var safeMs = Math.max(0, ms || 0);
    var totalSeconds = Math.floor(safeMs / 1000);
    var hours = Math.floor(totalSeconds / 3600);
    var minutes = Math.floor((totalSeconds % 3600) / 60);
    var seconds = totalSeconds % 60;
    if (includeSeconds) {
      return (
        String(hours).padStart(2, '0') + ':' +
        String(minutes).padStart(2, '0') + ':' +
        String(seconds).padStart(2, '0')
      );
    }
    return hours + 'h ' + String(minutes).padStart(2, '0') + 'm';
  }

  function formatHoursDecimal(ms) {
    var hrs = Math.max(0, ms || 0) / 3600000;
    return hrs.toFixed(2) + 'h';
  }

  function overlapMs(aStart, aEnd, bStart, bEnd) {
    var start = Math.max(aStart, bStart);
    var end = Math.min(aEnd, bEnd);
    return Math.max(0, end - start);
  }

  function getShiftMetrics(shift, nowMs) {
    var refNow = nowMs || now();
    var endMs = shift.clockOutMs || refNow;
    var grossMs = Math.max(0, endMs - shift.clockInMs);

    var paidBreakMs = 0;
    var unpaidBreakMs = 0;
    var activeBreak = null;
    var isFiTraining = String(shift.loginStatus || '').toLowerCase() === 'training' &&
      (shift.segments || []).some(function (sg) {
        return sg && (sg.projectId === 'ipermit-final-inspection' || String(sg.projectId || '').indexOf('final-inspection') !== -1);
      });

    var unpaidIntervals = [];
    (shift.breaks || []).forEach(function (brk) {
      var bEnd = brk.endMs || refNow;
      var dur = Math.max(0, bEnd - brk.startMs);
      if (!brk.endMs) {
        activeBreak = brk;
      }
      var isLunchBrk = String(brk.typeId || '').toLowerCase().indexOf('lunch') !== -1 ||
        String(brk.name || '').toLowerCase().indexOf('lunch') !== -1;
      var isPaidBrk = Boolean(brk.paid || (isFiTraining && isLunchBrk));
      if (isPaidBrk) {
        paidBreakMs += dur;
      } else {
        unpaidBreakMs += dur;
        unpaidIntervals.push({ startMs: brk.startMs, endMs: bEnd });
      }
    });

    var netWorkedMs = Math.max(0, grossMs - unpaidBreakMs);

    var rawBillableMs = 0;
    var nonBillableMs = 0;
    var rawRevenue = 0;

    var segments = shift.segments || [];
    if (segments.length === 0) {
      nonBillableMs = netWorkedMs;
    } else {
      segments.forEach(function (seg) {
        var sEnd = seg.endMs || endMs;
        var segGross = Math.max(0, sEnd - seg.startMs);
        var segUnpaidBreak = 0;
        unpaidIntervals.forEach(function (iv) {
          segUnpaidBreak += overlapMs(seg.startMs, sEnd, iv.startMs, iv.endMs);
        });
        var segNet = Math.max(0, segGross - segUnpaidBreak);
        var segProj = (seg.projectId && Solari.Store && typeof Solari.Store.getProjectById === 'function')
          ? Solari.Store.getProjectById(seg.projectId)
          : null;
        var isSolariMgmt = String(seg.projectId || '').indexOf('solari-mgmt-') === 0 ||
          (segProj && segProj.client === 'Solari Management');
        if (seg.billable && !isSolariMgmt) {
          rawBillableMs += segNet;
          var effRate = (seg.projectId && Solari.Store && typeof Solari.Store.getEffectiveWorkflowRate === 'function')
            ? Solari.Store.getEffectiveWorkflowRate(seg.projectId, seg.rate)
            : (Number(seg.rate) || 0);
          rawRevenue += (segNet / 3600000) * effRate;
        } else {
          nonBillableMs += segNet;
        }
      });
    }

    var EIGHT_H_MS = 8 * 3600000;
    var regularBillableMs = Math.min(rawBillableMs, EIGHT_H_MS);
    var excessBillableMs = Math.max(0, rawBillableMs - EIGHT_H_MS);
    var excessApprovalStatus = excessBillableMs > 0 ? (shift.excessApprovalStatus || 'Pending') : 'None';
    var billableMs = (excessApprovalStatus === 'Approved') ? rawBillableMs : regularBillableMs;
    var pendingExcessMs = (excessBillableMs > 0 && excessApprovalStatus === 'Pending') ? excessBillableMs : 0;
    var revenue = rawBillableMs > 0 ? (rawRevenue * (billableMs / rawBillableMs)) : 0;

    return {
      grossMs: grossMs,
      paidBreakMs: paidBreakMs,
      unpaidBreakMs: unpaidBreakMs,
      totalBreakMs: paidBreakMs + unpaidBreakMs,
      netWorkedMs: netWorkedMs,
      rawBillableMs: rawBillableMs,
      regularBillableMs: regularBillableMs,
      excessBillableMs: excessBillableMs,
      pendingExcessMs: pendingExcessMs,
      excessApprovalStatus: excessApprovalStatus,
      billableMs: billableMs,
      nonBillableMs: nonBillableMs,
      revenue: revenue,
      activeBreak: activeBreak,
      isOpen: !shift.clockOutMs
    };
  }

  function summarizeShifts(shifts, nowMs) {
    var totals = {
      shiftCount: shifts.length,
      grossMs: 0,
      paidBreakMs: 0,
      unpaidBreakMs: 0,
      totalBreakMs: 0,
      netWorkedMs: 0,
      rawBillableMs: 0,
      regularBillableMs: 0,
      excessBillableMs: 0,
      pendingExcessMs: 0,
      billableMs: 0,
      nonBillableMs: 0,
      revenue: 0
    };
    shifts.forEach(function (sh) {
      var m = getShiftMetrics(sh, nowMs);
      totals.grossMs += m.grossMs;
      totals.paidBreakMs += m.paidBreakMs;
      totals.unpaidBreakMs += m.unpaidBreakMs;
      totals.totalBreakMs += m.totalBreakMs;
      totals.netWorkedMs += m.netWorkedMs;
      totals.rawBillableMs += m.rawBillableMs;
      totals.regularBillableMs += m.regularBillableMs;
      totals.excessBillableMs += m.excessBillableMs;
      totals.pendingExcessMs += m.pendingExcessMs;
      totals.billableMs += m.billableMs;
      totals.nonBillableMs += m.nonBillableMs;
      totals.revenue += m.revenue;
    });
    return totals;
  }

  function getPreviousDaySummary(state, employeeId, timeZone, refMs) {
    var tz = timeZone || state.selectedTimezone;
    var prevKey = getPreviousDayKey(tz, refMs);
    var matching = (state.shifts || []).filter(function (sh) {
      if (sh.employeeId !== employeeId) return false;
      return getDateKeyInZone(sh.clockInMs, tz) === prevKey;
    });
    var summary = summarizeShifts(matching, refMs);
    summary.dateKey = prevKey;
    summary.formattedDate = formatDateKeyReadable(prevKey);
    summary.timeZone = tz;
    return summary;
  }

  function isLateClockIn(clockInMs, scheduledStart, timeZone) {
    var parts = (scheduledStart || '09:00').split(':').map(Number);
    var schedMins = (parts[0] || 9) * 60 + (parts[1] || 0);
    var actualMins = getMinutesSinceMidnightInZone(clockInMs, timeZone);
    return actualMins > schedMins + 10; // 10 minute grace window
  }

  function isWeekendDateKey(dateKey) {
    var parts = dateKey.split('-').map(Number);
    var d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
    var day = d.getUTCDay();
    return day === 0 || day === 6;
  }

  function isDateOnApprovedPto(ptoRequests, employeeId, dateKey) {
    return (ptoRequests || []).some(function (req) {
      return (
        req.employeeId === employeeId &&
        req.status === 'Approved' &&
        dateKey >= req.startDate &&
        dateKey <= req.endDate
      );
    });
  }

  function computePtoBalance(employee, ptoRequests, refNowMs) {
    var refNow = refNowMs || now();
    var currentYear = new Date(refNow).getFullYear();
    var cyclesWorked = 0;

    if (typeof employee.billingCyclesWorked === 'number' && !isNaN(employee.billingCyclesWorked)) {
      cyclesWorked = Math.max(0, Number(employee.billingCyclesWorked));
    } else {
      var yearStartMs = Date.UTC(currentYear, 0, 1);
      var startStr = employee.activeStartDate || employee.hireDate || '';
      var parsedStart = startStr ? Date.parse(startStr + 'T00:00:00Z') : yearStartMs;
      var effectiveStartMs = Math.max(yearStartMs, isNaN(parsedStart) ? yearStartMs : parsedStart);
      var elapsedDays = Math.max(0, Math.floor((refNow - effectiveStartMs) / 86400000));
      cyclesWorked = Math.floor(elapsedDays / 15);
    }

    var ptoCapHours = 56; // 7 days * 8h/day per calendar year
    var slCapHours = 40;  // 5 days * 8h/day per calendar year
    var vacTotal = Math.min(ptoCapHours, Math.round(cyclesWorked * 3 * 100) / 100);
    var sickTotal = Math.min(slCapHours, Math.round(cyclesWorked * 1.5 * 100) / 100);

    var used = { vacation: 0, sick: 0, personal: 0 };
    var pending = { vacation: 0, sick: 0, personal: 0 };

    // Contractual non-carryover: only count leave taken within the current calendar year
    (ptoRequests || []).forEach(function (req) {
      if (req.employeeId !== employee.id) return;
      var reqYear = req.startDate ? Number(String(req.startDate).slice(0, 4)) : currentYear;
      if (reqYear && reqYear !== currentYear) return;
      var bucket = (req.type === 'sick') ? 'sick' : (req.type === 'vacation' || req.type === 'pto' ? 'vacation' : 'vacation');
      if (req.status === 'Approved') {
        used[bucket] = (used[bucket] || 0) + Number(req.hours || 0);
      } else if (req.status === 'Pending') {
        pending[bucket] = (pending[bucket] || 0) + Number(req.hours || 0);
      }
    });

    return {
      calendarYear: currentYear,
      cyclesWorked: cyclesWorked,
      vacation: {
        total: vacTotal,
        capHours: ptoCapHours,
        capDays: 7,
        ratePerCycle: 3,
        used: used.vacation,
        pending: pending.vacation,
        remaining: Math.max(0, Math.round((vacTotal - used.vacation) * 100) / 100)
      },
      sick: {
        total: sickTotal,
        capHours: slCapHours,
        capDays: 5,
        ratePerCycle: 1.5,
        used: used.sick,
        pending: pending.sick,
        remaining: Math.max(0, Math.round((sickTotal - used.sick) * 100) / 100)
      },
      personal: {
        total: 0,
        used: 0,
        pending: 0,
        remaining: 0
      }
    };
  }

  function zonedDateTimeToMs(dateKey, timeStr, timeZone) {
    var dParts = dateKey.split('-').map(Number);
    var tParts = (timeStr || '09:00').split(':').map(Number);
    var guessUtc = Date.UTC(dParts[0], dParts[1] - 1, dParts[2], tParts[0] || 0, tParts[1] || 0, 0);

    var tzParts = new Intl.DateTimeFormat('en-US', {
      timeZone: normalizeTimeZone(timeZone),
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).formatToParts(new Date(guessUtc));
    var map = {};
    tzParts.forEach(function (p) { map[p.type] = p.value; });
    var h = Number(map.hour) === 24 ? 0 : Number(map.hour);
    var asIfUtc = Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      h,
      Number(map.minute),
      Number(map.second)
    );
    var offsetMs = asIfUtc - guessUtc;
    return guessUtc - offsetMs;
  }

  function computeCompletedBillingCycles(startDateKey, refNowMs, timeZone) {
    var tz = timeZone || 'Asia/Manila';
    var ref = refNowMs || now();
    var todayKey = getDateKeyInZone(ref, tz);
    var curYear = Number(todayKey.slice(0, 4));
    var effStart = (startDateKey && /^\d{4}-\d{2}-\d{2}$/.test(startDateKey)) ? startDateKey : (curYear + '-01-01');
    var yearStart = curYear + '-01-01';
    if (effStart < yearStart) effStart = yearStart;
    if (effStart >= todayKey) return 0;

    var completed = 0;
    for (var m = 1; m <= 12; m++) {
      var mm = String(m).padStart(2, '0');
      var lastDay = new Date(Date.UTC(curYear, m, 0)).getUTCDate();
      var p1End = curYear + '-' + mm + '-15';
      var p2Start = curYear + '-' + mm + '-16';
      var p2End = curYear + '-' + mm + '-' + String(lastDay).padStart(2, '0');
      if (effStart <= p1End && todayKey > p1End) completed++;
      if (effStart <= p2End && todayKey > p2End) completed++;
    }
    return Math.min(24, Math.max(0, completed));
  }

  function getCutoffPeriod(refNowMs, timeZone) {
    var tz = timeZone || 'Asia/Manila';
    var todayKey = getDateKeyInZone(refNowMs || now(), tz);
    var parts = todayKey.split('-').map(Number);
    var y = parts[0];
    var m = parts[1];
    var d = parts[2];
    var mmStr = String(m).padStart(2, '0');
    var startKey, endKey, paydayKey;
    if (d <= 15) {
      startKey = y + '-' + mmStr + '-01';
      endKey = y + '-' + mmStr + '-15';
      paydayKey = y + '-' + mmStr + '-20';
    } else {
      var lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      startKey = y + '-' + mmStr + '-16';
      endKey = y + '-' + mmStr + '-' + String(lastDay).padStart(2, '0');
      var nextM = m === 12 ? 1 : m + 1;
      var nextY = m === 12 ? y + 1 : y;
      paydayKey = nextY + '-' + String(nextM).padStart(2, '0') + '-05';
    }
    var workdays = 0;
    var cur = startKey;
    while (cur <= endKey) {
      if (!isWeekendDateKey(cur)) workdays++;
      cur = shiftDateKey(cur, 1);
    }
    return {
      todayKey: todayKey,
      startKey: startKey,
      endKey: endKey,
      paydayKey: paydayKey,
      workdays: Math.max(10, workdays),
      label: formatDateKeyReadable(startKey).replace(/,\s*\d{4}$/, '') + ' – ' + formatDateKeyReadable(endKey).replace(/,\s*\d{4}$/, ''),
      paydayLabel: formatDateKeyReadable(paydayKey).replace(/,\s*\d{4}$/, '')
    };
  }

  function getPayrollCutoffOptions(refNowMs, timeZone, count) {
    var tz = timeZone || 'Asia/Manila';
    var ref = refNowMs || now();
    var todayKey = getDateKeyInZone(ref, tz);
    var parts = todayKey.split('-').map(Number);
    var y = parts[0];
    var m = parts[1];
    var half = parts[2] <= 15 ? 1 : 2;
    var limit = Math.max(1, Number(count) || 6);
    var out = [];
    for (var i = 0; i < limit; i++) {
      var mmStr = String(m).padStart(2, '0');
      var startKey = half === 1 ? (y + '-' + mmStr + '-01') : (y + '-' + mmStr + '-16');
      var lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      var endKey = half === 1 ? (y + '-' + mmStr + '-15') : (y + '-' + mmStr + '-' + String(lastDay).padStart(2, '0'));
      var key = y + '-' + mmStr + '-' + half;
      var rangeTxt = formatDateKeyReadable(startKey).replace(/,\s*\d{4}$/, '') + ' – ' + formatDateKeyReadable(endKey);
      out.push({
        key: key,
        startKey: startKey,
        endKey: endKey,
        isCurrent: i === 0,
        label: rangeTxt + (i === 0 ? ' (Current Cut-off)' : (i === 1 ? ' (Previous Cut-off)' : ''))
      });
      if (half === 2) {
        half = 1;
      } else {
        half = 2;
        m--;
        if (m < 1) { m = 12; y--; }
      }
    }
    return out;
  }

  function countWeekdaysInRange(startKey, endKey) {
    if (!startKey || !endKey || startKey > endKey) return 10;
    var cnt = 0;
    var cur = startKey;
    var guard = 0;
    while (cur <= endKey && guard < 40) {
      if (!isWeekendDateKey(cur)) cnt++;
      cur = shiftDateKey(cur, 1);
      guard++;
    }
    return Math.max(10, cnt);
  }

  function computeEmployeeCutoffPayout(emp, empShifts, allSchedules, allPtoRequests, cutoffStartKey, cutoffEndKey, timeZone, refNowMs) {
    var ref = refNowMs || now();
    var tz = normalizeTimeZone(timeZone || 'America/Los_Angeles');
    var todayKey = getDateKeyInZone(ref, tz);
    var baseMonthlyPhp = Number((emp && (emp.monthlyCompensation || emp.monthlySalary)) || 32000);
    if (baseMonthlyPhp > 0 && baseMonthlyPhp < 5000 && emp && emp.usdToPhpRate) {
      baseMonthlyPhp = baseMonthlyPhp * Number(emp.usdToPhpRate);
    }
    if (!Number.isFinite(baseMonthlyPhp) || baseMonthlyPhp <= 0) baseMonthlyPhp = 32000;
    var stipendMonthlyPhp = Math.max(0, Number((emp && emp.internetStipendAmount) || 0));
    var monthlyTotalPhp = baseMonthlyPhp + stipendMonthlyPhp;
    var cutoffFlatCapPhp = Math.round((monthlyTotalPhp / 2) * 100) / 100;

    // Resolve cut-off bounds if not explicitly provided
    var startKey = cutoffStartKey || '';
    var endKey = cutoffEndKey || '';
    if (!startKey || !endKey) {
      var refSh = (empShifts && empShifts[0] && empShifts[0].clockInMs) ? empShifts[0].clockInMs : ref;
      var autoCo = getCutoffPeriod(refSh, tz);
      startKey = autoCo.startKey;
      endKey = autoCo.endKey;
    }

    // Group shifts in cut-off by calendar day (deduplicates overlapping/duplicate punches on the same date)
    var dayMap = {};
    var totalApprovedExcessMs = 0;
    var totalUnapprovedExcessMs = 0;
    (empShifts || []).forEach(function (sh) {
      if (!sh || !sh.clockInMs) return;
      var dk = getDateKeyInZone(sh.clockInMs, tz);
      if (startKey && dk < startKey) return;
      if (endKey && dk > endKey) return;
      var m = getShiftMetrics(sh, ref);
      var shNetMs = m.netWorkedMs || m.billableMs || 0;
      var shRegMs = Math.min(8 * 3600000, shNetMs);
      if (!dayMap[dk]) {
        dayMap[dk] = {
          dateKey: dk,
          earliestClockInMs: sh.clockInMs,
          maxShiftNetMs: shNetMs,
          regularMs: shRegMs,
          rawTotalNetMs: shNetMs,
          shifts: []
        };
      } else {
        if (sh.clockInMs < dayMap[dk].earliestClockInMs) dayMap[dk].earliestClockInMs = sh.clockInMs;
        if (shNetMs > dayMap[dk].maxShiftNetMs) dayMap[dk].maxShiftNetMs = shNetMs;
        dayMap[dk].rawTotalNetMs += shNetMs;
        // Cap daily regular credit at 8h regardless of duplicate shifts or unapproved overtime
        dayMap[dk].regularMs = Math.min(8 * 3600000, dayMap[dk].rawTotalNetMs);
      }
      dayMap[dk].shifts.push(sh);
      // Only count explicitly manager-approved excess >= 15 mins (ignores trivial sub-minute clock-out drift)
      if (m.excessBillableMs >= 15 * 60000 && m.excessApprovalStatus === 'Approved') {
        totalApprovedExcessMs += m.excessBillableMs;
      } else if (m.excessBillableMs > 0) {
        totalUnapprovedExcessMs += m.excessBillableMs;
      }
    });

    // Build employee's scheduled days inside cut-off
    var empId = emp ? emp.id : '';
    var schedByDate = {};
    (allSchedules || []).forEach(function (sc) {
      if (!sc || sc.employeeId !== empId || !sc.dateKey) return;
      if (sc.dateKey < startKey || sc.dateKey > endKey) return;
      if (!schedByDate[sc.dateKey]) schedByDate[sc.dateKey] = sc;
    });
    var schedDates = Object.keys(schedByDate).sort();
    var expectedDates = [];
    if (schedDates.length > 0) {
      expectedDates = schedDates;
    } else {
      var curD = startKey;
      var g = 0;
      while (curD <= endKey && g < 40) {
        if (!isWeekendDateKey(curD)) expectedDates.push(curD);
        curD = shiftDateKey(curD, 1);
        g++;
      }
    }
    var expectedDays = Math.max(1, expectedDates.length || countWeekdaysInRange(startKey, endKey));
    var dailyRatePhp = cutoffFlatCapPhp / expectedDays;
    var hourlyRatePhp = dailyRatePhp / 8;
    var perMinRatePhp = hourlyRatePhp / 60;

    // Approved paid leave hours by date
    var ptoByDate = {};
    (allPtoRequests || []).forEach(function (req) {
      if (!req || req.employeeId !== empId || req.status !== 'Approved') return;
      if (!req.startDate || req.endDate < startKey || req.startDate > endKey) return;
      var dCur = req.startDate < startKey ? startKey : req.startDate;
      var dEnd = (req.endDate || req.startDate) > endKey ? endKey : (req.endDate || req.startDate);
      var spanDays = 0;
      var dTmp = dCur;
      var gg = 0;
      while (dTmp <= dEnd && gg < 32) {
        if (!isWeekendDateKey(dTmp)) spanDays++;
        dTmp = shiftDateKey(dTmp, 1);
        gg++;
      }
      var perDayHrs = spanDays > 0 ? (Number(req.hours || 8) / spanDays) : Number(req.hours || 8);
      dTmp = dCur;
      gg = 0;
      while (dTmp <= dEnd && gg < 32) {
        if (!isWeekendDateKey(dTmp)) {
          ptoByDate[dTmp] = (ptoByDate[dTmp] || 0) + perDayHrs;
        }
        dTmp = shiftDateKey(dTmp, 1);
        gg++;
      }
    });

    var elapsedExpectedDays = 0;
    var presentDays = 0;
    var absentDays = 0;
    var totalLateMinutes = 0;
    var totalUndertimeHours = 0;
    var totalCappedRegularMs = 0;

    expectedDates.forEach(function (dk) {
      if (dk > todayKey) return;
      elapsedExpectedDays++;
      var dayEntry = dayMap[dk];
      var dayPtoHrs = Math.min(8, Number(ptoByDate[dk] || 0));
      if (dayEntry) {
        presentDays++;
        totalCappedRegularMs += dayEntry.regularMs;
        var sc = schedByDate[dk];
        var dayLateMins = 0;
        if (sc && !sc.flexible && sc.start && /^([01]?\d|2[0-3]):([0-5]\d)$/.test(String(sc.start).trim())) {
          var sTz = normalizeTimeZone(sc.timezone && sc.timezone !== 'General' ? sc.timezone : tz);
          var sp = String(sc.start).trim().split(':').map(Number);
          var schedMins = sp[0] * 60 + sp[1];
          var actualMins = getMinutesSinceMidnightInZone(dayEntry.earliestClockInMs, sTz);
          if (actualMins > schedMins + 10) {
            dayLateMins = actualMins - schedMins;
            totalLateMinutes += dayLateMins;
          }
        }
        var dayWorkedHrs = dayEntry.regularMs / 3600000;
        // Undertime only if worked + paid leave < 7.95h (3-min tolerance) and do not double-deduct late mins
        var rawShortfallHrs = Math.max(0, 8 - dayWorkedHrs - dayPtoHrs);
        if (rawShortfallHrs > 0.05) {
          var netUndertime = Math.max(0, rawShortfallHrs - (dayLateMins / 60));
          totalUndertimeHours += netUndertime;
        }
      } else if (dayPtoHrs >= 4) {
        presentDays++;
        totalCappedRegularMs += Math.min(8, dayPtoHrs) * 3600000;
      } else {
        absentDays++;
      }
    });

    // Include any non-scheduled worked days in regularMs display (without exceeding cutoffFlatCapPhp)
    Object.keys(dayMap).forEach(function (dk) {
      if (expectedDates.indexOf(dk) === -1) {
        totalCappedRegularMs += dayMap[dk].regularMs;
      }
    });

    var lateDeductionPhp = Math.round(totalLateMinutes * perMinRatePhp * 100) / 100;
    var undertimeDeductionPhp = Math.round(totalUndertimeHours * hourlyRatePhp * 100) / 100;
    var absenceDeductionPhp = Math.round(absentDays * dailyRatePhp * 100) / 100;
    var approvedExcessHours = totalApprovedExcessMs / 3600000;
    var approvedExcessPayoutPhp = Math.round(approvedExcessHours * hourlyRatePhp * 100) / 100;

    var isCutoffCompleted = todayKey > endKey;
    var baseBeforeDedPhp = isCutoffCompleted
      ? cutoffFlatCapPhp
      : (elapsedExpectedDays >= expectedDays
          ? cutoffFlatCapPhp
          : Math.round((elapsedExpectedDays * dailyRatePhp) * 100) / 100);

    var regularPayoutPhp = Math.max(0, Math.round((baseBeforeDedPhp - absenceDeductionPhp - lateDeductionPhp - undertimeDeductionPhp) * 100) / 100);
    if (regularPayoutPhp > cutoffFlatCapPhp) regularPayoutPhp = cutoffFlatCapPhp;
    if (isCutoffCompleted && absentDays === 0 && totalLateMinutes === 0 && totalUndertimeHours === 0 && presentDays >= expectedDays) {
      regularPayoutPhp = cutoffFlatCapPhp;
    }
    var totalPayoutPhp = Math.round((regularPayoutPhp + approvedExcessPayoutPhp) * 100) / 100;

    return {
      startKey: startKey,
      endKey: endKey,
      baseMonthlyPhp: baseMonthlyPhp,
      stipendMonthlyPhp: stipendMonthlyPhp,
      monthlyTotalPhp: monthlyTotalPhp,
      cutoffFlatCapPhp: cutoffFlatCapPhp,
      expectedDays: expectedDays,
      elapsedExpectedDays: elapsedExpectedDays,
      presentDays: presentDays,
      absentDays: absentDays,
      totalLateMinutes: totalLateMinutes,
      totalUndertimeHours: Math.round(totalUndertimeHours * 100) / 100,
      lateDeductionPhp: lateDeductionPhp,
      undertimeDeductionPhp: undertimeDeductionPhp,
      absenceDeductionPhp: absenceDeductionPhp,
      approvedExcessHours: Math.round(approvedExcessHours * 100) / 100,
      approvedExcessPayoutPhp: approvedExcessPayoutPhp,
      unapprovedExcessMs: totalUnapprovedExcessMs,
      cappedRegularMs: Math.min(expectedDays * 8 * 3600000, totalCappedRegularMs),
      dailyRatePhp: Math.round(dailyRatePhp * 100) / 100,
      hourlyRatePhp: Math.round(hourlyRatePhp * 100) / 100,
      regularPayoutPhp: regularPayoutPhp,
      totalPayoutPhp: totalPayoutPhp
    };
  }

  function computeCutoffPayroll(employees, shifts, ptoRequests, refNowMs, timeZone) {
    var ref = refNowMs || now();
    var tz = timeZone || 'Asia/Manila';
    var period = getCutoffPeriod(ref, tz);
    var totalEarnedPhp = 0;
    var totalSemiMonthlyCap = 0;
    var totalHoursInCutoff = 0;
    var perEmployee = {};

    (employees || []).forEach(function (emp) {
      if (!emp || emp.status === 'Terminated' || emp.status === 'Revoked') return;
      var monthlyPhp = Number(emp.monthlyCompensation || emp.monthlySalary || 32000);
      var semiMonthlyCap = monthlyPhp / 2;
      var targetHours = period.workdays * 8;
      var empShifts = (shifts || []).filter(function (sh) {
        if (sh.employeeId !== emp.id) return false;
        var dk = getDateKeyInZone(sh.clockInMs, tz);
        return dk >= period.startKey && dk <= period.endKey;
      });
      var empNetHours = summarizeShifts(empShifts, ref).netWorkedMs / 3600000;
      var empPtoHours = 0;
      (ptoRequests || []).forEach(function (req) {
        if (req.employeeId !== emp.id || req.status !== 'Approved') return;
        if (req.endDate >= period.startKey && req.startDate <= period.endKey) {
          empPtoHours += Number(req.hours || 0);
        }
      });
      var hourlyEquiv = semiMonthlyCap / Math.max(1, targetHours);
      var earnedPhp = Math.min(semiMonthlyCap, Math.round((empNetHours + empPtoHours) * hourlyEquiv * 100) / 100);
      totalEarnedPhp += earnedPhp;
      totalSemiMonthlyCap += semiMonthlyCap;
      totalHoursInCutoff += empNetHours;
      perEmployee[emp.id] = {
        earnedPhp: earnedPhp,
        semiMonthlyCap: semiMonthlyCap,
        hours: Math.round(empNetHours * 100) / 100
      };
    });

    return {
      period: period,
      totalEarnedPhp: Math.round(totalEarnedPhp * 100) / 100,
      totalSemiMonthlyCap: Math.round(totalSemiMonthlyCap * 100) / 100,
      totalHoursInCutoff: Math.round(totalHoursInCutoff * 100) / 100,
      perEmployee: perEmployee
    };
  }

  function computeScheduleCellStatus(emp, schedItem, dateKey, shifts, ptoRequests, todayKey, refNowMs, timeZone) {
    var tz = timeZone || 'Asia/Manila';
    if (isDateOnApprovedPto(ptoRequests, emp.id, dateKey)) {
      return { color: 'pto', label: 'Approved PTO' };
    }
    var dayShifts = (shifts || []).filter(function (sh) {
      return sh.employeeId === emp.id && getDateKeyInZone(sh.clockInMs, tz) === dateKey;
    });
    if (schedItem) {
      if (dayShifts.length) {
        if (schedItem.flexible) {
          return { color: 'green', label: 'Clocked In' };
        }
        var earliest = dayShifts.reduce(function (minSh, cur) {
          return cur.clockInMs < minSh.clockInMs ? cur : minSh;
        }, dayShifts[0]);
        var late = isLateClockIn(earliest.clockInMs, schedItem.start || emp.scheduledStart || '09:00', tz);
        return late
          ? { color: 'orange', label: 'Late (>10m)' }
          : { color: 'green', label: 'On Time' };
      }
      if (dateKey < todayKey) {
        return { color: 'red', label: 'Missed / No Clock-In' };
      }
      if (dateKey === todayKey) {
        var curMins = getMinutesSinceMidnightInZone(refNowMs || now(), tz);
        var eParts = String(schedItem.end || '18:00').split(':').map(Number);
        var endMins = (eParts[0] || 18) * 60 + (eParts[1] || 0);
        if (curMins > endMins) {
          return { color: 'red', label: 'Missed / No Clock-In' };
        }
      }
      return { color: 'white', label: 'Upcoming Schedule' };
    }
    if (dayShifts.length) {
      return { color: 'green', label: 'Logged Shift' };
    }
    if (dateKey < todayKey) {
      return { color: 'gray', label: 'Past Date' };
    }
    return { color: 'white', label: 'Future / Off' };
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function getNthWeekdayOfMonth(year, month1, weekday0Sun, nth) {
    var firstDow = new Date(Date.UTC(year, month1 - 1, 1)).getUTCDay();
    var day = 1 + ((weekday0Sun - firstDow + 7) % 7) + (nth - 1) * 7;
    return year + '-' + pad2(month1) + '-' + pad2(day);
  }

  function getLastWeekdayOfMonth(year, month1, weekday0Sun) {
    var lastDay = new Date(Date.UTC(year, month1, 0)).getUTCDate();
    var lastDow = new Date(Date.UTC(year, month1 - 1, lastDay)).getUTCDay();
    var day = lastDay - ((lastDow - weekday0Sun + 7) % 7);
    return year + '-' + pad2(month1) + '-' + pad2(day);
  }

  function observedFixedHoliday(year, month1, dayNum) {
    var d = new Date(Date.UTC(year, month1 - 1, dayNum));
    var dow = d.getUTCDay();
    if (dow === 6) d.setUTCDate(d.getUTCDate() - 1);
    else if (dow === 0) d.setUTCDate(d.getUTCDate() + 1);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function getUsHolidaysMap(year) {
    var y = Number(year) || new Date(now()).getUTCFullYear();
    var map = {};
    map[observedFixedHoliday(y, 1, 1)] = "New Year's Day (US)";
    map[getNthWeekdayOfMonth(y, 1, 1, 3)] = 'Martin Luther King Jr. Day';
    map[getNthWeekdayOfMonth(y, 2, 1, 3)] = "Presidents' Day";
    map[getLastWeekdayOfMonth(y, 5, 1)] = 'Memorial Day';
    map[observedFixedHoliday(y, 6, 19)] = 'Juneteenth National Independence Day';
    map[observedFixedHoliday(y, 7, 4)] = 'Independence Day (US)';
    map[getNthWeekdayOfMonth(y, 9, 1, 1)] = 'Labor Day';
    map[getNthWeekdayOfMonth(y, 10, 1, 2)] = 'Columbus Day';
    map[observedFixedHoliday(y, 11, 11)] = 'Veterans Day';
    map[getNthWeekdayOfMonth(y, 11, 4, 4)] = 'Thanksgiving Day';
    map[observedFixedHoliday(y, 12, 25)] = 'Christmas Day (US)';
    return map;
  }

  function getBreakOvertimeInfo(brk, nowMs) {
    if (!brk || brk.isCoaching) {
      return { isOver: false, isLunch: false, elapsedMs: 0, expectedMinutes: 0, overMs: 0, label: '' };
    }
    var typeLow = String(brk.typeId || '').toLowerCase();
    var nameLow = String(brk.name || '').toLowerCase();
    var isLunch = typeLow.indexOf('lunch') !== -1 || nameLow.indexOf('lunch') !== -1;
    var expectedMinutes = Number(brk.expectedMinutes) || 0;
    if (!expectedMinutes) {
      if (isLunch) expectedMinutes = 60;
      else if (typeLow.indexOf('bio') !== -1 || nameLow.indexOf('bio') !== -1) expectedMinutes = 5;
      else if (typeLow.indexOf('break') !== -1 || typeLow.indexOf('short') !== -1 || nameLow.indexOf('break') !== -1) expectedMinutes = 10;
    }
    var refNow = typeof nowMs === 'number' ? nowMs : now();
    var endMs = brk.endMs ? Number(brk.endMs) : refNow;
    var startMs = Number(brk.startMs || 0);
    var elapsedMs = startMs > 0 ? Math.max(0, endMs - startMs) : 0;
    var limitMs = expectedMinutes * 60000;
    var isOver = expectedMinutes > 0 && elapsedMs > limitMs;
    var overMs = isOver ? (elapsedMs - limitMs) : 0;
    var label = isOver ? (isLunch ? 'Overlunch' : 'Overbreak') : '';
    return {
      isOver: isOver,
      isLunch: isLunch,
      elapsedMs: elapsedMs,
      expectedMinutes: expectedMinutes,
      overMs: overMs,
      label: label
    };
  }

  Solari.Time = {
    now: now,
    setClockOffsetMs: setClockOffsetMs,
    getClockOffsetMs: getClockOffsetMs,
    normalizeTimeZone: normalizeTimeZone,
    getDateKeyInZone: getDateKeyInZone,
    shiftDateKey: shiftDateKey,
    getPreviousDayKey: getPreviousDayKey,
    formatTimeInZone: formatTimeInZone,
    formatDateInZone: formatDateInZone,
    formatDateKeyReadable: formatDateKeyReadable,
    getZoneOffsetLabel: getZoneOffsetLabel,
    getMinutesSinceMidnightInZone: getMinutesSinceMidnightInZone,
    formatDuration: formatDuration,
    formatHoursDecimal: formatHoursDecimal,
    getShiftMetrics: getShiftMetrics,
    summarizeShifts: summarizeShifts,
    getPreviousDaySummary: getPreviousDaySummary,
    isLateClockIn: isLateClockIn,
    isWeekendDateKey: isWeekendDateKey,
    isDateOnApprovedPto: isDateOnApprovedPto,
    computePtoBalance: computePtoBalance,
    getCutoffPeriod: getCutoffPeriod,
    getPayrollCutoffOptions: getPayrollCutoffOptions,
    computeCompletedBillingCycles: computeCompletedBillingCycles,
    computeEmployeeCutoffPayout: computeEmployeeCutoffPayout,
    computeCutoffPayroll: computeCutoffPayroll,
    computeScheduleCellStatus: computeScheduleCellStatus,
    getUsHolidaysMap: getUsHolidaysMap,
    zonedDateTimeToMs: zonedDateTimeToMs,
    getBreakOvertimeInfo: getBreakOvertimeInfo
  };
})(window);
