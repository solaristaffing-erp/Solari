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
      var bEnd = brk.endMs || endMs;
      var dur = Math.max(0, bEnd - brk.startMs);
      if (!brk.endMs && !shift.clockOutMs) {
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
    var otReq = shift.otRequest && typeof shift.otRequest === 'object' ? shift.otRequest : null;
    var excessApprovalStatus = 'None';
    if (otReq && otReq.status) {
      excessApprovalStatus = otReq.status;
    } else if (excessBillableMs > 0) {
      excessApprovalStatus = shift.excessApprovalStatus || 'Pending';
    }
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
      rawRevenue: rawRevenue,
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

  function getWeekStartKey(dateKey) {
    if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey))) return '';
    var parts = String(dateKey).split('-').map(Number);
    var d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
    var wd = d.getUTCDay();
    var diff = wd === 0 ? -6 : (1 - wd);
    return shiftDateKey(dateKey, diff);
  }

  function isEmployeeAutoBillable(emp) {
    if (!emp) return true;
    var roles = Array.isArray(emp.roles) && emp.roles.length
      ? emp.roles.map(function (r) { return String(r || '').trim(); }).filter(Boolean)
      : (emp.role ? [String(emp.role).trim()] : ['Agent']);
    if (!roles.length) return true;
    var nonAgentRoles = ['Supervisor', 'Manager', 'Director', 'Executive', 'HR', 'Admin', 'CEO'];
    var hasNonAgentRole = roles.some(function (r) {
      return nonAgentRoles.indexOf(r) !== -1;
    });
    if (hasNonAgentRole) return false;
    return roles.some(function (r) {
      return r.toLowerCase().indexOf('agent') !== -1;
    });
  }

  function getEmployeeEffectiveStartDate(emp, allCandidates) {
    if (!emp) return '';
    var directTrain = String(emp.trainingStartDate || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(directTrain)) return directTrain;
    // Fall back to linked Recruitment candidate's trainingStartDate if available
    var candList = Array.isArray(allCandidates)
      ? allCandidates
      : ((Solari.Store && typeof Solari.Store.getState === 'function' && Solari.Store.getState())
          ? (Solari.Store.getState().candidates || [])
          : []);
    if (candList.length) {
      var empMail = String(emp.email || '').trim().toLowerCase();
      var matchedCand = candList.find(function (c) {
        if (!c) return false;
        if (c.linkedEmployeeId && c.linkedEmployeeId === emp.id) return true;
        if (empMail && String(c.email || '').trim().toLowerCase() === empMail) return true;
        return false;
      });
      if (matchedCand) {
        var cTrain = String(matchedCand.trainingStartDate || '').trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(cTrain)) return cTrain;
      }
    }
    var cands = [emp.activeStartDate, emp.hireDate];
    for (var i = 0; i < cands.length; i++) {
      var v = String(cands[i] || '').trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    }
    return '';
  }

  function computeShiftOvertimeMap(allShifts, employees, timeZone, refNowMs) {
    var ref = refNowMs || now();
    var tz = normalizeTimeZone(timeZone || 'America/Los_Angeles');
    var EIGHT_H_MS = 8 * 3600000;
    var FORTY_H_MS = 40 * 3600000;
    var empById = {};
    (employees || []).forEach(function (e) {
      if (e && e.id) empById[e.id] = e;
    });

    var sorted = (allShifts || []).filter(function (sh) {
      return sh && sh.id && sh.clockInMs;
    }).slice().sort(function (a, b) {
      return (Number(a.clockInMs) - Number(b.clockInMs)) || String(a.id).localeCompare(String(b.id));
    });

    var dayPriorNetByEmpDate = {};
    var weekPriorRegByEmpWeek = {};
    var weekTotalNetByEmpWeek = {};
    var result = {};

    sorted.forEach(function (sh) {
      var emp = empById[sh.employeeId] || null;
      var dk = getDateKeyInZone(sh.clockInMs, tz);
      var wk = getWeekStartKey(dk);
      var m = getShiftMetrics(sh, ref);
      var netMs = Math.max(0, m.netWorkedMs || 0);

      var empDateKey = String(sh.employeeId || '') + '::' + dk;
      var empWeekKey = String(sh.employeeId || '') + '::' + wk;
      var dayPrior = dayPriorNetByEmpDate[empDateKey] || 0;
      var weekPriorReg = weekPriorRegByEmpWeek[empWeekKey] || 0;

      // Daily (>8h/day) & Weekly (>40h/week) overtime without double-counting
      var dayRegMs = Math.max(0, Math.min(netMs, EIGHT_H_MS - dayPrior));
      var dailyOtMs = Math.max(0, netMs - dayRegMs);
      var weekRegAllowedMs = Math.max(0, Math.min(dayRegMs, FORTY_H_MS - weekPriorReg));
      var weeklyOtMs = Math.max(0, dayRegMs - weekRegAllowedMs);
      var eligibleOtMs = dailyOtMs + weeklyOtMs;

      dayPriorNetByEmpDate[empDateKey] = dayPrior + netMs;
      weekPriorRegByEmpWeek[empWeekKey] = weekPriorReg + weekRegAllowedMs;
      weekTotalNetByEmpWeek[empWeekKey] = (weekTotalNetByEmpWeek[empWeekKey] || 0) + netMs;

      var otReq = sh.otRequest && typeof sh.otRequest === 'object' ? sh.otRequest : null;
      var otStatus = 'None';
      if (otReq && otReq.status) {
        otStatus = otReq.status;
      } else if (eligibleOtMs > 0 && sh.excessApprovalStatus === 'Approved') {
        otStatus = 'Approved';
      } else if (eligibleOtMs > 0 && sh.excessApprovalStatus === 'Rejected') {
        otStatus = 'Rejected';
      } else if (eligibleOtMs > 0) {
        otStatus = 'Eligible';
      }

      var requestedOtMs = 0;
      if (otReq && Number(otReq.requestedMs) > 0) {
        requestedOtMs = Number(otReq.requestedMs);
      } else if (otReq && Number(otReq.requestedHours) > 0) {
        requestedOtMs = Math.round(Number(otReq.requestedHours) * 3600000);
      } else if (otStatus === 'Approved') {
        requestedOtMs = eligibleOtMs;
      }

      var approvedOtMs = 0;
      if (otStatus === 'Approved') {
        approvedOtMs = requestedOtMs > 0 ? Math.min(Math.max(eligibleOtMs, requestedOtMs), requestedOtMs) : eligibleOtMs;
      }

      // Auto-billability by profile role: Agents -> Billable, all other roles -> Non-Billable
      var autoBillable = isEmployeeAutoBillable(emp);
      var segs = sh.segments || [];
      var allSegsSolariInternal = segs.length > 0 && segs.every(function (sg) {
        if (!sg) return true;
        var p = (sg.projectId && Solari.Store && typeof Solari.Store.getProjectById === 'function')
          ? Solari.Store.getProjectById(sg.projectId)
          : null;
        return String(sg.projectId || '').indexOf('solari-mgmt-') === 0 || (p && p.client === 'Solari Management');
      });
      var isShiftBillable = autoBillable && !allSegsSolariInternal;

      // Enforce 40-hour weekly & 8-hour daily billable lock for regular hours;
      // exempt APPROVED OT hours from the 40-hour billable cap.
      var regularBillableMs = isShiftBillable ? weekRegAllowedMs : 0;
      var billableOtMs = isShiftBillable ? approvedOtMs : 0;
      var effectiveBillableMs = regularBillableMs + billableOtMs;
      var effectiveNonBillableMs = Math.max(0, netMs - effectiveBillableMs);

      var effRev = 0;
      if (isShiftBillable && effectiveBillableMs > 0) {
        if (m.rawBillableMs > 0 && m.rawRevenue > 0) {
          effRev = m.rawRevenue * (effectiveBillableMs / m.rawBillableMs);
        } else if (segs.length > 0) {
          var firstSeg = segs[0];
          var rateFallback = (firstSeg && firstSeg.projectId && Solari.Store && typeof Solari.Store.getEffectiveWorkflowRate === 'function')
            ? Solari.Store.getEffectiveWorkflowRate(firstSeg.projectId, firstSeg.rate)
            : (Number(firstSeg && firstSeg.rate) || 0);
          effRev = (effectiveBillableMs / 3600000) * rateFallback;
        }
      }

      result[sh.id] = {
        shiftId: sh.id,
        employeeId: sh.employeeId,
        dateKey: dk,
        weekStartKey: wk,
        autoBillable: autoBillable,
        isShiftBillable: isShiftBillable,
        netWorkedMs: netMs,
        regularWithin40Ms: weekRegAllowedMs,
        dailyOtMs: dailyOtMs,
        weeklyOtMs: weeklyOtMs,
        eligibleOtMs: eligibleOtMs,
        otStatus: otStatus,
        otRequest: otReq,
        requestedOtMs: requestedOtMs,
        approvedOtMs: approvedOtMs,
        regularBillableMs: regularBillableMs,
        billableOtMs: billableOtMs,
        effectiveBillableMs: effectiveBillableMs,
        effectiveNonBillableMs: effectiveNonBillableMs,
        effectiveRevenue: effRev,
        weekCumulativeRegularMs: weekPriorRegByEmpWeek[empWeekKey],
        weekCumulativeTotalMs: weekTotalNetByEmpWeek[empWeekKey],
        cappedBy40h: weeklyOtMs > 0 && approvedOtMs < weeklyOtMs,
        metrics: m
      };
    });

    return result;
  }

  function computeEmployeeCutoffPayout(emp, empShifts, allSchedules, allPtoRequests, cutoffStartKey, cutoffEndKey, timeZone, refNowMs, opts) {
    var options = opts || {};
    var approvedOnly = options.approvedOnly !== false;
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
    var fullCutoffFlatCapPhp = Math.round((monthlyTotalPhp / 2) * 100) / 100;

    // Resolve cut-off bounds if not explicitly provided
    var startKey = cutoffStartKey || '';
    var endKey = cutoffEndKey || '';
    if (!startKey || !endKey) {
      var refSh = (empShifts && empShifts[0] && empShifts[0].clockInMs) ? empShifts[0].clockInMs : ref;
      var autoCo = getCutoffPeriod(refSh, tz);
      startKey = autoCo.startKey;
      endKey = autoCo.endKey;
    }

    // Resolve employee Training Date (prioritizes trainingStartDate, linked candidate trainingStartDate, activeStartDate, hireDate)
    var effectiveStartDate = getEmployeeEffectiveStartDate(emp, options.candidates);

    // Resolve US/company holidays in cut-off year so holidays are never falsely flagged as absences
    var cutoffYear = Number(String(startKey).slice(0, 4)) || new Date(ref).getUTCFullYear();
    var holidaysMap = (Solari.Store && typeof Solari.Store.getAllHolidaysMap === 'function')
      ? Solari.Store.getAllHolidaysMap(cutoffYear)
      : (typeof getUsHolidaysMap === 'function' ? getUsHolidaysMap(cutoffYear) : {});

    // Build employee's explicit schedules inside cut-off
    var empId = emp ? emp.id : '';
    var schedByDate = {};
    (allSchedules || []).forEach(function (sc) {
      if (!sc || sc.employeeId !== empId || !sc.dateKey) return;
      if (sc.dateKey < startKey || sc.dateKey > endKey) return;
      if (!schedByDate[sc.dateKey]) schedByDate[sc.dateKey] = sc;
    });

    // Standard cut-off working days ALWAYS span the full cut-off (all Mon-Fri non-holiday weekdays)
    // so the employee's fixed monthly salary & fixed daily rate are retained even on partial-period schedules!
    var fullCutoffWorkdayList = [];
    var curD = startKey;
    var g = 0;
    while (curD <= endKey && g < 40) {
      if (!isWeekendDateKey(curD) && !holidaysMap[curD]) {
        fullCutoffWorkdayList.push(curD);
      }
      curD = shiftDateKey(curD, 1);
      g++;
    }
    var schedDates = Object.keys(schedByDate).filter(function (dk) { return !holidaysMap[dk]; }).sort();
    var totalCutoffExpectedDays = Math.max(1, fullCutoffWorkdayList.length || countWeekdaysInRange(startKey, endKey));

    // When explicit schedules exist for this cut-off, evaluate attendance/absences strictly against
    // the employee's scheduled workdays (so unscheduled days / days off are NOT falsely marked absent),
    // while still counting per day against the fixed daily rate derived from fixed monthly salary.
    // When no schedules exist in the cut-off, fall back to Mon-Fri non-holiday workdays from Training Date.
    var baseExpectedDates = schedDates.length > 0 ? schedDates : fullCutoffWorkdayList;
    var eligibleExpectedDates = baseExpectedDates.slice();
    if (effectiveStartDate) {
      if (effectiveStartDate > endKey) {
        eligibleExpectedDates = [];
      } else if (effectiveStartDate > startKey) {
        eligibleExpectedDates = eligibleExpectedDates.filter(function (dk) { return dk >= effectiveStartDate; });
      }
    }
    // Also exclude dates after terminationDate if employee was terminated mid-cutoff
    var termDate = String((emp && emp.terminationDate) || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(termDate) && termDate < endKey) {
      eligibleExpectedDates = eligibleExpectedDates.filter(function (dk) { return dk <= termDate; });
    }

    var isProrated = eligibleExpectedDates.length < totalCutoffExpectedDays ||
      Boolean(effectiveStartDate && effectiveStartDate > startKey);
    var prorationFactor = isProrated
      ? Math.min(1, totalCutoffExpectedDays > 0 ? (eligibleExpectedDates.length / totalCutoffExpectedDays) : 0)
      : 1;
    var cutoffFlatCapPhp = Math.round(fullCutoffFlatCapPhp * prorationFactor * 100) / 100;
    var proratedStipendCutoffPhp = Math.round((stipendMonthlyPhp / 2) * prorationFactor * 100) / 100;
    var expectedDays = isProrated ? eligibleExpectedDates.length : totalCutoffExpectedDays;
    // Fixed daily rate anchored to employee's fixed monthly salary (monthlyTotal / 2 / full cut-off workdays)
    var dailyRatePhp = fullCutoffFlatCapPhp / totalCutoffExpectedDays;
    var hourlyRatePhp = dailyRatePhp / 8;
    var perMinRatePhp = hourlyRatePhp / 60;

    // Shared OT map across all available employee shifts (enforces >8h/day & >40h/wk OT + approved OT exemption)
    var otSourceShifts = (options.allShiftsForOt && options.allShiftsForOt.length)
      ? options.allShiftsForOt
      : (empShifts || []);
    var otMap = computeShiftOvertimeMap(otSourceShifts, emp ? [emp] : [], tz, ref);

    // Group shifts in cut-off by calendar day
    var loggedDayMap = {};
    var approvedDayMap = {};
    var totalApprovedOtMs = 0;
    var totalUnapprovedOtMs = 0;
    var totalApprovedRegularMs = 0;
    var totalUnapprovedRegularMs = 0;

    var empShiftTz = normalizeTimeZone((emp && emp.timezone) ? emp.timezone : tz);
    (empShifts || []).forEach(function (sh) {
      if (!sh || !sh.clockInMs) return;
      var dk = getDateKeyInZone(sh.clockInMs, empShiftTz);
      if (startKey && dk < startKey) return;
      if (endKey && dk > endKey) return;
      if (effectiveStartDate && dk < effectiveStartDate) return;

      var otInfo = otMap[sh.id];
      var m = otInfo ? otInfo.metrics : getShiftMetrics(sh, ref);
      var shNetMs = m.netWorkedMs || 0;
      var shRegMs = otInfo ? otInfo.regularWithin40Ms : Math.min(8 * 3600000, shNetMs);
      var isApprovedShift = (sh.approvalStatus || 'Pending') === 'Approved';

      if (!loggedDayMap[dk]) {
        loggedDayMap[dk] = {
          dateKey: dk,
          earliestClockInMs: sh.clockInMs,
          regularMs: Math.min(8 * 3600000, shRegMs),
          rawTotalNetMs: shNetMs,
          shifts: []
        };
      } else {
        if (sh.clockInMs < loggedDayMap[dk].earliestClockInMs) loggedDayMap[dk].earliestClockInMs = sh.clockInMs;
        loggedDayMap[dk].rawTotalNetMs += shNetMs;
        loggedDayMap[dk].regularMs = Math.min(8 * 3600000, loggedDayMap[dk].regularMs + shRegMs);
      }
      loggedDayMap[dk].shifts.push(sh);

      if (!approvedOnly || isApprovedShift) {
        if (!approvedDayMap[dk]) {
          approvedDayMap[dk] = {
            dateKey: dk,
            earliestClockInMs: sh.clockInMs,
            regularMs: Math.min(8 * 3600000, shRegMs),
            rawTotalNetMs: shNetMs,
            shifts: []
          };
        } else {
          if (sh.clockInMs < approvedDayMap[dk].earliestClockInMs) approvedDayMap[dk].earliestClockInMs = sh.clockInMs;
          approvedDayMap[dk].rawTotalNetMs += shNetMs;
          approvedDayMap[dk].regularMs = Math.min(8 * 3600000, approvedDayMap[dk].regularMs + shRegMs);
        }
        approvedDayMap[dk].shifts.push(sh);
        totalApprovedRegularMs += shRegMs;
      } else {
        totalUnapprovedRegularMs += shRegMs;
      }

      // Include OT ONLY once explicitly approved (exempt from 40h billable lock)
      var shApprovedOtMs = (otInfo && otInfo.otStatus === 'Approved' && sh.approvalStatus !== 'Rejected')
        ? (otInfo.approvedOtMs || 0)
        : 0;
      var shEligibleOtMs = otInfo ? (otInfo.eligibleOtMs || 0) : (m.excessBillableMs || 0);
      if (shApprovedOtMs > 0) {
        totalApprovedOtMs += shApprovedOtMs;
      } else if (shEligibleOtMs > 0) {
        totalUnapprovedOtMs += shEligibleOtMs;
      }
    });

    // Approved paid leave hours by date
    var ptoByDate = {};
    (allPtoRequests || []).forEach(function (req) {
      if (!req || req.employeeId !== empId || req.status !== 'Approved') return;
      if (!req.startDate || req.endDate < startKey || req.startDate > endKey) return;
      var dCur = req.startDate < startKey ? startKey : req.startDate;
      if (effectiveStartDate && dCur < effectiveStartDate) dCur = effectiveStartDate;
      var dEnd = (req.endDate || req.startDate) > endKey ? endKey : (req.endDate || req.startDate);
      if (dCur > dEnd) return;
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
    var pendingUnapprovedDays = 0;
    var absentDays = 0;
    var absentDates = [];
    var totalLateMinutes = 0;
    var allLoggedLateMinutes = 0;
    var lateDays = [];
    var totalUndertimeHours = 0;
    var totalCappedRegularMs = 0;
    var curNowMinsInTz = getMinutesSinceMidnightInZone(ref, tz);

    eligibleExpectedDates.forEach(function (dk) {
      if (dk > todayKey) return;
      var activeDayEntry = approvedDayMap[dk];
      var loggedEntry = loggedDayMap[dk];
      var dayPtoHrs = Math.min(8, Number(ptoByDate[dk] || 0));
      var sc = schedByDate[dk];

      // On today's date, if no clock-in yet and shift hasn't ended yet, don't prematurely mark absent
      if (dk === todayKey && !loggedEntry && dayPtoHrs < 4) {
        var todayEnded = false;
        if (sc && !sc.flexible && sc.end && /^([01]?\d|2[0-3]):([0-5]\d)$/.test(String(sc.end).trim())) {
          var sTzEnd = normalizeTimeZone(sc.timezone && sc.timezone !== 'General' ? sc.timezone : ((emp && emp.timezone) ? emp.timezone : tz));
          var ep = String(sc.end).trim().split(':').map(Number);
          var endMins = ep[0] * 60 + ep[1];
          var nowMinsEnd = getMinutesSinceMidnightInZone(ref, sTzEnd);
          if (nowMinsEnd > endMins) todayEnded = true;
        }
        if (!todayEnded) return;
      }

      // Compute late minutes accurately in the employee's/schedule's native timezone.
      // Flexible schedules (sc.flexible === true) NEVER incur lates even if a legacy emp.scheduledStart exists.
      var schedStartStr = sc
        ? (!sc.flexible && sc.start ? String(sc.start).trim() : '')
        : (emp && emp.scheduledStart ? String(emp.scheduledStart).trim() : '');
      var sTz = normalizeTimeZone((sc && sc.timezone && sc.timezone !== 'General') ? sc.timezone : ((emp && emp.timezone) ? emp.timezone : tz));
      var loggedLateMins = 0;
      if (loggedEntry && schedStartStr && /^([01]?\d|2[0-3]):([0-5]\d)$/.test(schedStartStr)) {
        var spL = schedStartStr.split(':').map(Number);
        var schedMinsL = spL[0] * 60 + spL[1];
        var actualMinsL = getMinutesSinceMidnightInZone(loggedEntry.earliestClockInMs, sTz);
        if (actualMinsL > schedMinsL + 10) {
          loggedLateMins = actualMinsL - schedMinsL;
          allLoggedLateMinutes += loggedLateMins;
          lateDays.push({
            dateKey: dk,
            lateMinutes: loggedLateMins,
            scheduledStart: schedStartStr,
            tz: sTz,
            approved: Boolean(activeDayEntry)
          });
        }
      }

      elapsedExpectedDays++;
      if (activeDayEntry) {
        presentDays++;
        totalCappedRegularMs += activeDayEntry.regularMs;
        var dayLateMins = 0;
        if (schedStartStr && /^([01]?\d|2[0-3]):([0-5]\d)$/.test(schedStartStr)) {
          var sp = schedStartStr.split(':').map(Number);
          var schedMins = sp[0] * 60 + sp[1];
          var actualMins = getMinutesSinceMidnightInZone(activeDayEntry.earliestClockInMs, sTz);
          if (actualMins > schedMins + 10) {
            dayLateMins = actualMins - schedMins;
            totalLateMinutes += dayLateMins;
          }
        }
        var dayWorkedHrs = activeDayEntry.regularMs / 3600000;
        var rawShortfallHrs = Math.max(0, 8 - dayWorkedHrs - dayPtoHrs);
        // Undertime has NO grace period (ignore only <1s floating-point noise); exclude late minutes already deducted above
        if (rawShortfallHrs > 0.00028) {
          var netUndertime = Math.max(0, rawShortfallHrs - (dayLateMins / 60));
          totalUndertimeHours += netUndertime;
        }
      } else if (dayPtoHrs >= 4) {
        presentDays++;
        totalCappedRegularMs += Math.min(8, dayPtoHrs) * 3600000;
      } else if (approvedOnly && loggedEntry) {
        // Clock-in WAS captured, awaiting approval — excluded from payout until approved, NOT marked absent
        pendingUnapprovedDays++;
      } else {
        // Automatically identify absent whenever NO clock-in is captured on an eligible workday
        absentDays++;
        absentDates.push(dk);
      }
    });

    // Include approved non-scheduled worked days (e.g. weekend/extra regular hours not exceeding weekly cap)
    Object.keys(approvedDayMap).forEach(function (dk) {
      if (eligibleExpectedDates.indexOf(dk) === -1) {
        totalCappedRegularMs += approvedDayMap[dk].regularMs;
      }
    });

    var lateDeductionPhp = Math.round(totalLateMinutes * perMinRatePhp * 100) / 100;
    var undertimeDeductionPhp = Math.round(totalUndertimeHours * hourlyRatePhp * 100) / 100;
    var absenceDeductionPhp = Math.round(absentDays * dailyRatePhp * 100) / 100;
    var approvedExcessHours = totalApprovedOtMs / 3600000;
    var approvedExcessPayoutPhp = Math.round(approvedExcessHours * hourlyRatePhp * 1.25 * 100) / 100;

    var isCutoffCompleted = todayKey > endKey;
    var regularPayoutPhp = 0;
    var baseBeforeDedPhp = 0;

    if (eligibleExpectedDates.length === 0 || (approvedOnly && presentDays === 0 && Object.keys(approvedDayMap).length === 0)) {
      baseBeforeDedPhp = 0;
      regularPayoutPhp = 0;
    } else if (approvedOnly) {
      var accountedDays = presentDays + absentDays;
      if (isCutoffCompleted && pendingUnapprovedDays === 0 && accountedDays >= eligibleExpectedDates.length) {
        baseBeforeDedPhp = cutoffFlatCapPhp;
      } else {
        baseBeforeDedPhp = Math.min(cutoffFlatCapPhp, Math.round(accountedDays * dailyRatePhp * 100) / 100);
      }
      regularPayoutPhp = Math.max(0, Math.round((baseBeforeDedPhp - absenceDeductionPhp - lateDeductionPhp - undertimeDeductionPhp) * 100) / 100);
      if (regularPayoutPhp > cutoffFlatCapPhp) regularPayoutPhp = cutoffFlatCapPhp;
      if (isCutoffCompleted && absentDays === 0 && pendingUnapprovedDays === 0 && totalLateMinutes === 0 && totalUndertimeHours === 0 && presentDays >= eligibleExpectedDates.length) {
        regularPayoutPhp = cutoffFlatCapPhp;
      }
    } else {
      baseBeforeDedPhp = isCutoffCompleted
        ? cutoffFlatCapPhp
        : (elapsedExpectedDays >= eligibleExpectedDates.length
            ? cutoffFlatCapPhp
            : Math.round((elapsedExpectedDays * dailyRatePhp) * 100) / 100);
      regularPayoutPhp = Math.max(0, Math.round((baseBeforeDedPhp - absenceDeductionPhp - lateDeductionPhp - undertimeDeductionPhp) * 100) / 100);
      if (regularPayoutPhp > cutoffFlatCapPhp) regularPayoutPhp = cutoffFlatCapPhp;
      if (isCutoffCompleted && absentDays === 0 && totalLateMinutes === 0 && totalUndertimeHours === 0 && presentDays >= eligibleExpectedDates.length) {
        regularPayoutPhp = cutoffFlatCapPhp;
      }
    }

    var totalPayoutPhp = Math.round((regularPayoutPhp + approvedExcessPayoutPhp) * 100) / 100;

    return {
      startKey: startKey,
      endKey: endKey,
      approvedOnly: approvedOnly,
      effectiveStartDate: effectiveStartDate,
      isProrated: isProrated,
      prorationFactor: Math.round(prorationFactor * 10000) / 10000,
      baseMonthlyPhp: baseMonthlyPhp,
      stipendMonthlyPhp: stipendMonthlyPhp,
      proratedStipendCutoffPhp: proratedStipendCutoffPhp,
      monthlyTotalPhp: monthlyTotalPhp,
      fullCutoffFlatCapPhp: fullCutoffFlatCapPhp,
      cutoffFlatCapPhp: cutoffFlatCapPhp,
      totalCutoffExpectedDays: totalCutoffExpectedDays,
      expectedDays: expectedDays,
      elapsedExpectedDays: elapsedExpectedDays,
      presentDays: presentDays,
      pendingUnapprovedDays: pendingUnapprovedDays,
      absentDays: absentDays,
      absentDates: absentDates,
      totalLateMinutes: totalLateMinutes,
      allLoggedLateMinutes: allLoggedLateMinutes,
      lateDays: lateDays,
      totalUndertimeHours: Math.round(totalUndertimeHours * 100) / 100,
      lateDeductionPhp: lateDeductionPhp,
      undertimeDeductionPhp: undertimeDeductionPhp,
      absenceDeductionPhp: absenceDeductionPhp,
      approvedOtMs: totalApprovedOtMs,
      approvedExcessHours: Math.round(approvedExcessHours * 100) / 100,
      approvedExcessPayoutPhp: approvedExcessPayoutPhp,
      unapprovedExcessMs: totalUnapprovedOtMs,
      cappedRegularMs: Math.min(Math.max(1, expectedDays) * 8 * 3600000, totalCappedRegularMs),
      approvedRegularMs: totalApprovedRegularMs,
      unapprovedRegularMs: totalUnapprovedRegularMs,
      baseBeforeDedPhp: baseBeforeDedPhp,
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

  function computeShiftLateInfo(shift, emp, schedules, fallbackTz) {
    if (!shift || !shift.clockInMs || !emp) {
      return { isLate: false, lateMinutes: 0, scheduledStart: '', tz: fallbackTz || 'America/Los_Angeles' };
    }
    var empTz = normalizeTimeZone((emp && emp.timezone) ? emp.timezone : (fallbackTz || 'America/Los_Angeles'));
    var empDk = getDateKeyInZone(shift.clockInMs, empTz);
    var fbTz = normalizeTimeZone(fallbackTz || empTz);
    var fbDk = getDateKeyInZone(shift.clockInMs, fbTz);
    var sc = null;
    if (Array.isArray(schedules)) {
      sc = schedules.find(function (s) {
        return s && s.employeeId === emp.id && (s.dateKey === empDk || s.dateKey === fbDk);
      }) || null;
    }
    // Flexible schedules are NEVER late even if a legacy emp.scheduledStart is present
    if (sc && sc.flexible) {
      return { isLate: false, lateMinutes: 0, scheduledStart: 'Flex', tz: empTz };
    }
    var schedStartStr = (sc && sc.start)
      ? String(sc.start).trim()
      : (emp && emp.scheduledStart ? String(emp.scheduledStart).trim() : '');
    if (!schedStartStr || !/^([01]?\d|2[0-3]):([0-5]\d)$/.test(schedStartStr)) {
      return { isLate: false, lateMinutes: 0, scheduledStart: '', tz: empTz };
    }
    var sTz = normalizeTimeZone((sc && sc.timezone && sc.timezone !== 'General') ? sc.timezone : empTz);
    var sp = schedStartStr.split(':').map(Number);
    var schedMins = sp[0] * 60 + sp[1];
    var actualMins = getMinutesSinceMidnightInZone(shift.clockInMs, sTz);
    var diff = actualMins - schedMins;
    if (diff > 10) {
      return {
        isLate: true,
        lateMinutes: diff,
        scheduledStart: schedStartStr,
        tz: sTz
      };
    }
    return { isLate: false, lateMinutes: 0, scheduledStart: schedStartStr, tz: sTz };
  }

  function computeScheduleCellStatus(emp, schedItem, dateKey, shifts, ptoRequests, todayKey, refNowMs, timeZone) {
    var tz = normalizeTimeZone((schedItem && schedItem.timezone && schedItem.timezone !== 'General')
      ? schedItem.timezone
      : ((emp && emp.timezone) ? emp.timezone : (timeZone || 'Asia/Manila')));
    var viewTz = normalizeTimeZone(timeZone || tz);
    if (isDateOnApprovedPto(ptoRequests, emp.id, dateKey)) {
      return { color: 'pto', label: 'Approved PTO' };
    }
    var dayShifts = (shifts || []).filter(function (sh) {
      if (!sh || sh.employeeId !== emp.id) return false;
      var dkNative = getDateKeyInZone(sh.clockInMs, tz);
      var dkView = getDateKeyInZone(sh.clockInMs, viewTz);
      return dkNative === dateKey || dkView === dateKey;
    });
    if (schedItem) {
      if (dayShifts.length) {
        if (schedItem.flexible) {
          return { color: 'green', label: 'Clocked In (Flex)' };
        }
        var earliest = dayShifts.reduce(function (minSh, cur) {
          return cur.clockInMs < minSh.clockInMs ? cur : minSh;
        }, dayShifts[0]);
        var targetStart = schedItem.start
          ? String(schedItem.start).trim()
          : (emp && emp.scheduledStart ? String(emp.scheduledStart).trim() : '');
        if (targetStart && /^([01]?\d|2[0-3]):([0-5]\d)$/.test(targetStart)) {
          var sp = targetStart.split(':').map(Number);
          var schedMins = sp[0] * 60 + sp[1];
          var actualMins = getMinutesSinceMidnightInZone(earliest.clockInMs, tz);
          if (actualMins > schedMins + 10) {
            var lateMins = actualMins - schedMins;
            return { color: 'orange', label: 'Late (' + lateMins + 'm)', lateMinutes: lateMins };
          }
          return { color: 'green', label: 'On Time' };
        }
        return { color: 'green', label: 'On Time' };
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
    computeShiftLateInfo: computeShiftLateInfo,
    isWeekendDateKey: isWeekendDateKey,
    isDateOnApprovedPto: isDateOnApprovedPto,
    computePtoBalance: computePtoBalance,
    getCutoffPeriod: getCutoffPeriod,
    getPayrollCutoffOptions: getPayrollCutoffOptions,
    getWeekStartKey: getWeekStartKey,
    isEmployeeAutoBillable: isEmployeeAutoBillable,
    getEmployeeEffectiveStartDate: getEmployeeEffectiveStartDate,
    computeShiftOvertimeMap: computeShiftOvertimeMap,
    computeCompletedBillingCycles: computeCompletedBillingCycles,
    computeEmployeeCutoffPayout: computeEmployeeCutoffPayout,
    computeCutoffPayroll: computeCutoffPayroll,
    computeScheduleCellStatus: computeScheduleCellStatus,
    getUsHolidaysMap: getUsHolidaysMap,
    zonedDateTimeToMs: zonedDateTimeToMs,
    getBreakOvertimeInfo: getBreakOvertimeInfo
  };
})(window);
