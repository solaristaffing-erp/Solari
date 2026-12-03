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

  function getDateKeyInZone(ms, timeZone) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone,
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
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: includeSeconds ? '2-digit' : undefined,
      hour12: true
    }).format(new Date(ms));
  }

  function formatDateInZone(ms, timeZone) {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }).format(new Date(ms));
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
      timeZone: timeZone,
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

  var DAILY_BILLABLE_CAP_MS = 8 * 3600000;

  function findSegmentForTime(segments, tsMs, fallbackEndMs) {
    var list = segments || [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      var sEnd = s.endMs || fallbackEndMs;
      if (tsMs >= s.startMs && tsMs <= sEnd) return s;
    }
    return list[0] || null;
  }

  /**
   * Break policy:
   * - Final Inspection: all breaks count as paid & billable.
   * - Auditing / Invoice: lunch/meal breaks (>= 25m or explicit lunch/meal type) are unpaid & non-billable.
   */
  function isBreakPaidForShift(brk, shift, refNowMs) {
    if (!brk) return false;
    var refNow = refNowMs || now();
    var endMs = (shift && shift.clockOutMs) || refNow;
    var seg = findSegmentForTime(shift && shift.segments, brk.startMs, endMs);
    var projId = String((seg && seg.projectId) || '').toLowerCase();
    var proj = (projId && Solari.Store && typeof Solari.Store.getProjectById === 'function')
      ? Solari.Store.getProjectById(seg.projectId)
      : null;
    var wfName = String((proj && proj.name) || (seg && seg.projectName) || '').toLowerCase();

    if (projId === 'ipermit-final-inspection' || wfName.indexOf('final inspection') !== -1) {
      return true;
    }
    if (
      projId === 'ipermit-auditing' ||
      projId === 'ipermit-invoice' ||
      wfName.indexOf('auditing') !== -1 ||
      wfName.indexOf('invoice') !== -1
    ) {
      var brkEnd = brk.endMs || refNow;
      var durMs = Math.max(0, brkEnd - brk.startMs);
      var brkName = String(brk.name || '');
      var isExplicitShort = /short|bio|15-min|10-min/i.test(brkName) || brk.typeId === 'short-15' || brk.typeId === 'bio-10';
      var isLunchOrMeal =
        brk.typeId === 'lunch-30' ||
        brk.typeId === 'meal-60' ||
        /lunch|meal/i.test(brkName) ||
        (!isExplicitShort && durMs >= 25 * 60000);
      return !isLunchOrMeal;
    }
    return Boolean(brk.paid);
  }

  function getShiftMetrics(shift, nowMs) {
    var refNow = nowMs || now();
    var endMs = shift.clockOutMs || refNow;
    var grossMs = Math.max(0, endMs - shift.clockInMs);

    var paidBreakMs = 0;
    var unpaidBreakMs = 0;
    var activeBreak = null;

    var unpaidIntervals = [];
    (shift.breaks || []).forEach(function (brk) {
      var bEnd = brk.endMs || refNow;
      var dur = Math.max(0, bEnd - brk.startMs);
      if (!brk.endMs) {
        activeBreak = brk;
      }
      if (isBreakPaidForShift(brk, shift, refNow)) {
        paidBreakMs += dur;
      } else {
        unpaidBreakMs += dur;
        unpaidIntervals.push({ startMs: brk.startMs, endMs: bEnd });
      }
    });

    var netWorkedMs = Math.max(0, grossMs - unpaidBreakMs);

    var billableMs = 0;
    var nonBillableMs = 0;
    var revenue = 0;
    var segmentMetrics = [];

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
        var segBillMs = 0;
        var segRev = 0;
        if (seg.billable) {
          segBillMs = segNet;
          billableMs += segNet;
          var effRate = (seg.projectId && Solari.Store && typeof Solari.Store.getEffectiveWorkflowRate === 'function')
            ? Solari.Store.getEffectiveWorkflowRate(seg.projectId, seg.rate)
            : (Number(seg.rate) || 0);
          segRev = (segNet / 3600000) * effRate;
          revenue += segRev;
        } else {
          nonBillableMs += segNet;
        }
        segmentMetrics.push({
          segment: seg,
          netMs: segNet,
          billableMs: segBillMs,
          revenue: segRev
        });
      });
    }

    // Cap single-shift billable hours at 8h per user; record 0 OT.
    if (billableMs > DAILY_BILLABLE_CAP_MS) {
      var capRatio = DAILY_BILLABLE_CAP_MS / billableMs;
      billableMs = DAILY_BILLABLE_CAP_MS;
      revenue = revenue * capRatio;
      segmentMetrics.forEach(function (sm) {
        sm.billableMs = sm.billableMs * capRatio;
        sm.revenue = sm.revenue * capRatio;
      });
    }

    return {
      grossMs: grossMs,
      paidBreakMs: paidBreakMs,
      unpaidBreakMs: unpaidBreakMs,
      totalBreakMs: paidBreakMs + unpaidBreakMs,
      netWorkedMs: netWorkedMs,
      billableMs: billableMs,
      nonBillableMs: nonBillableMs,
      overtimeMs: 0,
      revenue: revenue,
      segmentMetrics: segmentMetrics,
      activeBreak: activeBreak,
      isOpen: !shift.clockOutMs
    };
  }

  /**
   * Computes shift metrics while enforcing the 8-hour daily billable cap per user (0 OT).
   */
  function getCappedShiftEntries(shifts, timeZone, nowMs) {
    var refNow = nowMs || now();
    var tz = timeZone || 'America/Los_Angeles';
    var usedByEmpDay = {};
    var chronological = (shifts || []).slice().sort(function (a, b) {
      return (a.clockInMs || 0) - (b.clockInMs || 0);
    });
    var cappedById = {};
    chronological.forEach(function (sh) {
      var m = getShiftMetrics(sh, refNow);
      var dk = getDateKeyInZone(sh.clockInMs, tz);
      var empDayKey = String(sh.employeeId || '') + '|' + dk;
      var used = usedByEmpDay[empDayKey] || 0;
      var remainingCap = Math.max(0, DAILY_BILLABLE_CAP_MS - used);
      var dayRatio = m.billableMs > remainingCap && m.billableMs > 0 ? (remainingCap / m.billableMs) : 1;
      var cappedBillMs = m.billableMs * dayRatio;
      var cappedRev = m.revenue * dayRatio;
      usedByEmpDay[empDayKey] = used + cappedBillMs;
      cappedById[sh.id] = {
        shift: sh,
        metrics: m,
        billableMs: cappedBillMs,
        revenue: cappedRev,
        dayRatio: dayRatio
      };
    });
    return (shifts || []).map(function (sh) { return cappedById[sh.id]; });
  }

  function summarizeShifts(shifts, nowMs, timeZone) {
    var totals = {
      shiftCount: shifts.length,
      grossMs: 0,
      paidBreakMs: 0,
      unpaidBreakMs: 0,
      totalBreakMs: 0,
      netWorkedMs: 0,
      billableMs: 0,
      nonBillableMs: 0,
      overtimeMs: 0,
      revenue: 0
    };
    var entries = getCappedShiftEntries(shifts, timeZone, nowMs);
    entries.forEach(function (entry) {
      var m = entry.metrics;
      totals.grossMs += m.grossMs;
      totals.paidBreakMs += m.paidBreakMs;
      totals.unpaidBreakMs += m.unpaidBreakMs;
      totals.totalBreakMs += m.totalBreakMs;
      totals.netWorkedMs += m.netWorkedMs;
      totals.billableMs += entry.billableMs;
      totals.nonBillableMs += m.nonBillableMs;
      totals.revenue += entry.revenue;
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
      timeZone: timeZone,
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

  Solari.Time = {
    now: now,
    setClockOffsetMs: setClockOffsetMs,
    getClockOffsetMs: getClockOffsetMs,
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
    isBreakPaidForShift: isBreakPaidForShift,
    getShiftMetrics: getShiftMetrics,
    getCappedShiftEntries: getCappedShiftEntries,
    summarizeShifts: summarizeShifts,
    getPreviousDaySummary: getPreviousDaySummary,
    isLateClockIn: isLateClockIn,
    isWeekendDateKey: isWeekendDateKey,
    isDateOnApprovedPto: isDateOnApprovedPto,
    computePtoBalance: computePtoBalance,
    getCutoffPeriod: getCutoffPeriod,
    computeCutoffPayroll: computeCutoffPayroll,
    computeScheduleCellStatus: computeScheduleCellStatus,
    zonedDateTimeToMs: zonedDateTimeToMs
  };
})(window);
