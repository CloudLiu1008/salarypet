'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/salary-core');

function settings(overrides = {}) {
  return core.normalizeSettings({
    monthlySalary: 22000,
    attendanceType: '双休',
    workStartTime: '09:00',
    workEndTime: '18:00',
    lunchStartTime: '12:00',
    lunchEndTime: '13:00',
    lunchReminderMinutes: 5,
    bigSmallRest: {
      referenceDate: '2026-08-10',
      referenceIsDoubleRest: true,
    },
    ...overrides,
  });
}

test('双休只把周一到周五计为工作日', () => {
  const value = settings();
  assert.equal(core.isWorkingDay(new Date(2026, 7, 10), value), true);
  assert.equal(core.isWorkingDay(new Date(2026, 7, 15), value), false);
  assert.equal(core.isWorkingDay(new Date(2026, 7, 16), value), false);
});

test('大小休的周六隔周交替', () => {
  const value = settings({ attendanceType: '大小休' });
  assert.equal(core.isWorkingDay(new Date(2026, 7, 15), value), false);
  assert.equal(core.isWorkingDay(new Date(2026, 7, 22), value), true);
  assert.equal(core.isWorkingDay(new Date(2026, 7, 29), value), false);

  const singleReferenceWeek = settings({
    attendanceType: '大小休',
    bigSmallRest: {
      referenceDate: '2026-08-10',
      referenceIsDoubleRest: false,
    },
  });
  assert.equal(core.isDoubleRestWeek(new Date(2026, 7, 15), singleReferenceWeek), false);
  assert.equal(core.isDoubleRestWeek(new Date(2026, 7, 22), singleReferenceWeek), true);
  assert.equal(core.isWorkingDay(new Date(2026, 7, 15), singleReferenceWeek), true);
  assert.equal(core.isWorkingDay(new Date(2026, 7, 22), singleReferenceWeek), false);
});

test('状态边界在开始和结束时刻切换', () => {
  const value = settings();
  assert.equal(core.getWorkState(new Date(2026, 7, 13, 8, 59, 59), value), 'before');
  assert.equal(core.getWorkState(new Date(2026, 7, 13, 9, 0, 0), value), 'working');
  assert.equal(core.getWorkState(new Date(2026, 7, 13, 12, 0, 0), value), 'lunch');
  assert.equal(core.getWorkState(new Date(2026, 7, 13, 12, 59, 59), value), 'lunch');
  assert.equal(core.getWorkState(new Date(2026, 7, 13, 13, 0, 0), value), 'working');
  assert.equal(core.getWorkState(new Date(2026, 7, 13, 17, 59, 59), value), 'working');
  assert.equal(core.getWorkState(new Date(2026, 7, 13, 18, 0, 0), value), 'overtime');
});

test('今日只有下班后才计为已完成工作日', () => {
  const value = settings();
  assert.equal(core.getCompletedWorkingDays(new Date(2026, 7, 13, 8, 0), value), 8);
  assert.equal(core.getCompletedWorkingDays(new Date(2026, 7, 13, 18, 0), value), 9);
});

test('当日收入在下班后封顶为日薪', () => {
  const value = settings();
  const noon = new Date(2026, 7, 13, 13, 30);
  const end = new Date(2026, 7, 13, 18, 0);
  const overtime = new Date(2026, 7, 13, 22, 0);
  const metrics = core.getSalaryMetrics(end, value);
  assert.ok(core.getEarnedToday(noon, value) > 0);
  assert.equal(core.getEarnedToday(end, value), metrics.dailySalary);
  assert.equal(core.getEarnedToday(overtime, value), metrics.dailySalary);
});

test('有效工时扣除午休，午休期间收入保持不变', () => {
  const value = settings();
  const metrics = core.getSalaryMetrics(new Date(2026, 7, 13, 10, 0), value);
  assert.equal(metrics.workSeconds, 8 * 3600);
  const lunchStartIncome = core.getEarnedToday(new Date(2026, 7, 13, 12, 0), value);
  assert.equal(core.getEarnedToday(new Date(2026, 7, 13, 12, 30), value), lunchStartIncome);
  assert.equal(core.getEarnedToday(new Date(2026, 7, 13, 12, 59, 59), value), lunchStartIncome);
  assert.ok(core.getEarnedToday(new Date(2026, 7, 13, 13, 0, 1), value) > lunchStartIncome);
});

test('拒绝非法薪资、时间和跨日班次', () => {
  assert.throws(() => settings({ monthlySalary: -1 }), /月薪/);
  assert.throws(() => settings({ monthlySalary: '22000' }), /月薪/);
  assert.throws(() => settings({ workStartTime: '9:00' }), /HH:mm/);
  assert.throws(() => settings({ workStartTime: '18:00', workEndTime: '09:00' }), /跨日班次/);
  assert.throws(() => settings({ lunchStartTime: '08:00' }), /午休时间/);
  assert.throws(() => settings({ lunchEndTime: '12:00' }), /午休时间/);
  assert.throws(() => settings({ lunchReminderMinutes: 4 }), /3 或 5/);
});

test('损坏的大小休锚点回退到本周一', () => {
  const value = core.normalizeSettings({
    monthlySalary: 10000,
    attendanceType: '大小休',
    workStartTime: '09:00',
    workEndTime: '18:00',
    lunchStartTime: '12:00',
    lunchEndTime: '13:00',
    lunchReminderMinutes: 5,
    bigSmallRest: { referenceDate: 'not-a-date', referenceIsDoubleRest: false },
  }, { now: new Date(2026, 7, 13) });
  assert.equal(value.bigSmallRest.referenceDate, '2026-08-10');
  assert.equal(value.bigSmallRest.referenceIsDoubleRest, false);
});
