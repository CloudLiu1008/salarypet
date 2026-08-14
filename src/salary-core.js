(function initSalaryCore(globalScope, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (globalScope) globalScope.SalaryCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createSalaryCore() {
  'use strict';

  const ATTENDANCE_TYPES = Object.freeze(['单休', '双休', '大小休']);
  const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function toDateKey(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function getThisMonday(date = new Date()) {
    const monday = new Date(date);
    const day = monday.getDay();
    monday.setDate(monday.getDate() + (day === 0 ? -6 : 1 - day));
    monday.setHours(0, 0, 0, 0);
    return toDateKey(monday);
  }

  function parseLocalDate(dateKey) {
    if (typeof dateKey !== 'string' || !DATE_PATTERN.test(dateKey)) return null;
    const [year, month, day] = dateKey.split('-').map(Number);
    const parsed = new Date(year, month - 1, day);
    if (
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month - 1 ||
      parsed.getDate() !== day
    ) return null;
    parsed.setHours(0, 0, 0, 0);
    return parsed;
  }

  function timeToMinutes(value) {
    if (typeof value !== 'string' || !TIME_PATTERN.test(value)) return null;
    const [hours, minutes] = value.split(':').map(Number);
    return hours * 60 + minutes;
  }

  function normalizeSettings(input, options = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new TypeError('设置数据格式无效');
    }

    const monthlySalary = input.monthlySalary;
    if (typeof monthlySalary !== 'number' || !Number.isFinite(monthlySalary) || monthlySalary <= 0 || monthlySalary > 100000000) {
      throw new RangeError('月薪必须是 0 到 1 亿元之间的有效数字');
    }

    const attendanceType = ATTENDANCE_TYPES.includes(input.attendanceType)
      ? input.attendanceType
      : null;
    if (!attendanceType) throw new RangeError('考勤类别无效');

    const workStartTime = input.workStartTime;
    const workEndTime = input.workEndTime;
    const startMinutes = timeToMinutes(workStartTime);
    const endMinutes = timeToMinutes(workEndTime);
    if (startMinutes === null || endMinutes === null) {
      throw new RangeError('上下班时间必须使用 HH:mm 格式');
    }
    if (endMinutes <= startMinutes) {
      throw new RangeError('下班时间必须晚于上班时间，当前版本暂不支持跨日班次');
    }

    const lunchStartTime = input.lunchStartTime || '12:00';
    const lunchEndTime = input.lunchEndTime || '13:00';
    const lunchStartMinutes = timeToMinutes(lunchStartTime);
    const lunchEndMinutes = timeToMinutes(lunchEndTime);
    if (lunchStartMinutes === null || lunchEndMinutes === null) {
      throw new RangeError('午休时间必须使用 HH:mm 格式');
    }
    if (!(startMinutes < lunchStartMinutes && lunchStartMinutes < lunchEndMinutes && lunchEndMinutes < endMinutes)) {
      throw new RangeError('午休时间必须位于上下班时间之间，且结束时间晚于开始时间');
    }
    const lunchReminderMinutes = input.lunchReminderMinutes === undefined
      ? 5
      : input.lunchReminderMinutes;
    if (![3, 5].includes(lunchReminderMinutes)) {
      throw new RangeError('午休提醒仅支持提前 3 或 5 分钟');
    }

    const restInput = input.bigSmallRest && typeof input.bigSmallRest === 'object'
      ? input.bigSmallRest
      : {};
    const referenceDate = parseLocalDate(restInput.referenceDate)
      ? restInput.referenceDate
      : getThisMonday(options.now || new Date());
    const referenceIsDoubleRest = typeof restInput.referenceIsDoubleRest === 'boolean'
      ? restInput.referenceIsDoubleRest
      : true;

    return {
      monthlySalary,
      attendanceType,
      workStartTime,
      workEndTime,
      lunchStartTime,
      lunchEndTime,
      lunchReminderMinutes,
      bigSmallRest: {
        referenceDate,
        referenceIsDoubleRest,
      },
    };
  }

  function weekOrdinal(date) {
    const mondayKey = getThisMonday(date);
    const [year, month, day] = mondayKey.split('-').map(Number);
    return Math.floor(Date.UTC(year, month - 1, day) / 604800000);
  }

  function isDoubleRestWeek(date, settings) {
    const reference = parseLocalDate(settings.bigSmallRest.referenceDate);
    if (!reference) return true;
    const weekDifference = weekOrdinal(date) - weekOrdinal(reference);
    return Math.abs(weekDifference) % 2 === 0
      ? settings.bigSmallRest.referenceIsDoubleRest
      : !settings.bigSmallRest.referenceIsDoubleRest;
  }

  function isWorkingDay(date, settings) {
    const day = date.getDay();
    if (settings.attendanceType === '单休') return day >= 1 && day <= 6;
    if (settings.attendanceType === '大小休') {
      if (day === 0) return false;
      return day !== 6 || !isDoubleRestWeek(date, settings);
    }
    return day >= 1 && day <= 5;
  }

  function getWorkingDaysInMonth(year, month, settings) {
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    let count = 0;
    for (let day = 1; day <= daysInMonth; day += 1) {
      if (isWorkingDay(new Date(year, month, day), settings)) count += 1;
    }
    return count;
  }

  function getSchedule(date, settings) {
    const startMinutes = timeToMinutes(settings.workStartTime);
    const endMinutes = timeToMinutes(settings.workEndTime);
    const lunchStartMinutes = timeToMinutes(settings.lunchStartTime);
    const lunchEndMinutes = timeToMinutes(settings.lunchEndTime);
    const start = new Date(date);
    start.setHours(Math.floor(startMinutes / 60), startMinutes % 60, 0, 0);
    const end = new Date(date);
    end.setHours(Math.floor(endMinutes / 60), endMinutes % 60, 0, 0);
    const lunchStart = new Date(date);
    lunchStart.setHours(Math.floor(lunchStartMinutes / 60), lunchStartMinutes % 60, 0, 0);
    const lunchEnd = new Date(date);
    lunchEnd.setHours(Math.floor(lunchEndMinutes / 60), lunchEndMinutes % 60, 0, 0);
    const lunchSeconds = (lunchEndMinutes - lunchStartMinutes) * 60;
    return {
      start,
      end,
      lunchStart,
      lunchEnd,
      lunchSeconds,
      workSeconds: (endMinutes - startMinutes) * 60 - lunchSeconds,
    };
  }

  function getPaidElapsedSeconds(date, settings) {
    const { start, end, lunchStart, lunchEnd, lunchSeconds, workSeconds } = getSchedule(date, settings);
    if (date <= start) return 0;
    if (date >= end) return workSeconds;
    const elapsed = (date - start) / 1000;
    if (date <= lunchStart) return elapsed;
    if (date < lunchEnd) return (lunchStart - start) / 1000;
    return Math.min(workSeconds, elapsed - lunchSeconds);
  }

  function getSalaryMetrics(date, settings) {
    const schedule = getSchedule(date, settings);
    const workingDays = getWorkingDaysInMonth(date.getFullYear(), date.getMonth(), settings);
    const dailySalary = workingDays > 0 ? settings.monthlySalary / workingDays : 0;
    const salaryPerSecond = schedule.workSeconds > 0 ? dailySalary / schedule.workSeconds : 0;
    return { ...schedule, workingDays, dailySalary, salaryPerSecond };
  }

  function getWorkState(date, settings) {
    if (!isWorkingDay(date, settings)) return 'rest';
    const { start, end, lunchStart, lunchEnd } = getSchedule(date, settings);
    if (date < start) return 'before';
    if (date >= lunchStart && date < lunchEnd) return 'lunch';
    if (date < end) return 'working';
    return 'overtime';
  }

  function getCompletedWorkingDays(date, settings) {
    let completed = 0;
    for (let day = 1; day <= date.getDate(); day += 1) {
      const candidate = new Date(date.getFullYear(), date.getMonth(), day);
      if (!isWorkingDay(candidate, settings)) continue;
      if (day < date.getDate()) {
        completed += 1;
        continue;
      }
      const { end } = getSchedule(candidate, settings);
      if (date >= end) completed += 1;
    }
    return completed;
  }

  function getEarnedToday(date, settings) {
    const metrics = getSalaryMetrics(date, settings);
    const state = getWorkState(date, settings);
    if (state === 'working' || state === 'lunch') {
      return Math.min(metrics.dailySalary, getPaidElapsedSeconds(date, settings) * metrics.salaryPerSecond);
    }
    if (state === 'overtime') return metrics.dailySalary;
    return 0;
  }

  return Object.freeze({
    ATTENDANCE_TYPES,
    getCompletedWorkingDays,
    getEarnedToday,
    getPaidElapsedSeconds,
    getSalaryMetrics,
    getSchedule,
    getThisMonday,
    getWorkingDaysInMonth,
    getWorkState,
    isDoubleRestWeek,
    isWorkingDay,
    normalizeSettings,
    parseLocalDate,
    timeToMinutes,
    toDateKey,
  });
});
