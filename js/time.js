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
      if (brk.paid) {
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
        if (seg.billable) {
          billableMs += segNet;
          var effRate = (seg.projectId && Solari.Store && typeof Solari.Store.getEffectiveWorkflowRate === 'function')
            ? Solari.Store.getEffectiveWorkflowRate(seg.projectId, seg.rate)
            : (Number(seg.rate) || 0);
          revenue += (segNet / 3600000) * effRate;
        } else {
          nonBillableMs += segNet;
        }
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

  function computePtoBalance(employee, ptoRequests) {
    var allowance = employee.ptoAllowance || { vacation: 120, sick: 64, personal: 24 };
    var used = { vacation: 0, sick: 0, personal: 0 };
    var pending = { vacation: 0, sick: 0, personal: 0 };

    (ptoRequests || []).forEach(function (req) {
      if (req.employeeId !== employee.id) return;
      if (req.status === 'Approved') {
        used[req.type] = (used[req.type] || 0) + Number(req.hours || 0);
      } else if (req.status === 'Pending') {
        pending[req.type] = (pending[req.type] || 0) + Number(req.hours || 0);
      }
    });

    return {
      vacation: {
        total: allowance.vacation || 0,
        used: used.vacation,
        pending: pending.vacation,
        remaining: Math.max(0, (allowance.vacation || 0) - used.vacation)
      },
      sick: {
        total: allowance.sick || 0,
        used: used.sick,
        pending: pending.sick,
        remaining: Math.max(0, (allowance.sick || 0) - used.sick)
      },
      personal: {
        total: allowance.personal || 0,
        used: used.personal,
        pending: pending.personal,
        remaining: Math.max(0, (allowance.personal || 0) - used.personal)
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
    getShiftMetrics: getShiftMetrics,
    summarizeShifts: summarizeShifts,
    getPreviousDaySummary: getPreviousDaySummary,
    isLateClockIn: isLateClockIn,
    isWeekendDateKey: isWeekendDateKey,
    isDateOnApprovedPto: isDateOnApprovedPto,
    computePtoBalance: computePtoBalance,
    zonedDateTimeToMs: zonedDateTimeToMs
  };
})(window);
