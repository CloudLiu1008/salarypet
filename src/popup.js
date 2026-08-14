'use strict';

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const STATUS_COPY = {
  working: ['工作中', '距离下班'],
  lunch: ['午休中', '距离午休结束'],
  overtime: ['已下班', '已下班'],
  before: ['未上班', '距离上班'],
  rest: ['休息日', '今日休息'],
};

let settings = null;
let currentMode = 'full';
let currentState = null;
let metrics = null;
let frameId = null;
let slowTimer = null;
let lastSecond = -1;

const byId = (id) => document.getElementById(id);
const ui = {
  panel: byId('popupCard'), icon: byId('iconMode'), drag: byId('dragHandle'), close: byId('closeBtn'),
  date: byId('dateText'), status: byId('statusPill'), statusText: byId('statusText'),
  clock: byId('liveClockTime'), moneyHero: byId('moneyHero'), moneyInt: byId('moneyInt'), moneyDec: byId('moneyDec'),
  stats: byId('statsSection'), countdownLabel: byId('countdownLabel'), countdown: byId('countdownTime'),
  worked: byId('workedTime'), rate: byId('salaryPerSecond'), overtime: byId('overtimeSection'),
  overtimeTime: byId('overtimeTime'), overtimeLoss: byId('overtimeLoss'), rest: byId('restSection'),
  month: byId('progressSection'), monthValue: byId('progressFraction'), iconDot: byId('iconDot'),
};

function formatDuration(value) {
  const seconds = Math.max(0, Math.floor(value));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function formatMoney(value) { return `¥${value.toFixed(6)}`; }

function updateMetrics(now = new Date()) {
  metrics = SalaryCore.getSalaryMetrics(now, settings);
  ui.rate.textContent = formatMoney(metrics.salaryPerSecond);
  const total = SalaryCore.getWorkingDaysInMonth(now.getFullYear(), now.getMonth(), settings);
  const done = SalaryCore.getCompletedWorkingDays(now, settings);
  ui.monthValue.textContent = `${done} / ${total} 天`;
}

function applyState(state) {
  currentState = state;
  const [statusText, countdownText] = STATUS_COPY[state];
  ui.panel.dataset.state = state;
  ui.status.className = `status-badge ${state}`;
  ui.statusText.textContent = statusText;
  ui.countdownLabel.textContent = countdownText;
  ui.iconDot.className = `pet-status ${state}`;
  ui.moneyHero.hidden = state === 'rest';
  ui.stats.hidden = state === 'rest';
  ui.rest.hidden = state !== 'rest';
  ui.overtime.hidden = state !== 'overtime';
}

function update(now) {
  if (!settings || !metrics) return;
  const state = SalaryCore.getWorkState(now, settings);
  if (state !== currentState) applyState(state);

  ui.date.textContent = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${WEEKDAYS[now.getDay()]}`;
  ui.clock.textContent = now.toLocaleTimeString('zh-CN', { hour12: false });

  const earned = SalaryCore.getEarnedToday(now, settings);
  const [major, minor] = formatMoney(earned).split('.');
  ui.moneyInt.textContent = major;
  ui.moneyDec.textContent = `.${minor}`;

  if (state === 'working') {
    ui.countdown.textContent = formatDuration((metrics.end - now) / 1000);
    ui.worked.textContent = formatDuration(SalaryCore.getPaidElapsedSeconds(now, settings));
  } else if (state === 'lunch') {
    ui.countdown.textContent = formatDuration((metrics.lunchEnd - now) / 1000);
    ui.worked.textContent = formatDuration(SalaryCore.getPaidElapsedSeconds(now, settings));
  } else if (state === 'before') {
    ui.countdown.textContent = formatDuration((metrics.start - now) / 1000);
    ui.worked.textContent = '00:00:00';
  } else if (state === 'overtime') {
    ui.countdown.textContent = '00:00:00';
    ui.worked.textContent = formatDuration(metrics.workSeconds);
    ui.overtimeTime.textContent = formatDuration((now - metrics.end) / 1000);
    ui.overtimeLoss.textContent = formatMoney(((now - metrics.end) / 1000) * metrics.salaryPerSecond);
  }
}

function animate() {
  const now = new Date();
  if (now.getSeconds() !== lastSecond) {
    lastSecond = now.getSeconds();
    update(now);
  } else if (currentState === 'working') {
    const earned = SalaryCore.getEarnedToday(now, settings);
    const [major, minor] = formatMoney(earned).split('.');
    ui.moneyInt.textContent = major;
    ui.moneyDec.textContent = `.${minor}`;
  }
  frameId = requestAnimationFrame(animate);
}

function setMode(mode) {
  currentMode = mode;
  document.body.classList.toggle('mode-icon', mode === 'icon');
  ui.panel.hidden = mode === 'icon';
  ui.icon.hidden = mode !== 'icon';
}

ui.close.addEventListener('click', () => window.salaryAPI.closePopup());
let iconPointer = null;
ui.icon.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  iconPointer = { id: event.pointerId, x: event.screenX, y: event.screenY, dragged: false };
  ui.icon.setPointerCapture(event.pointerId);
  window.salaryAPI.iconDragStart();
});
ui.icon.addEventListener('pointermove', (event) => {
  if (!iconPointer || iconPointer.id !== event.pointerId) return;
  if (Math.hypot(event.screenX - iconPointer.x, event.screenY - iconPointer.y) >= 4) iconPointer.dragged = true;
  if (iconPointer.dragged) window.salaryAPI.iconDragMove();
});
function finishIconPointer(event) {
  if (!iconPointer || iconPointer.id !== event.pointerId) return;
  const dragged = iconPointer.dragged;
  iconPointer = null;
  window.salaryAPI.iconDragEnd(dragged);
}
ui.icon.addEventListener('pointerup', finishIconPointer);
ui.icon.addEventListener('pointercancel', finishIconPointer);
window.salaryAPI.onModeChanged(setMode);
window.salaryAPI.onSettingsUpdated((value) => {
  settings = value;
  updateMetrics();
  applyState(SalaryCore.getWorkState(new Date(), settings));
  update(new Date());
});
document.addEventListener('contextmenu', (event) => event.preventDefault());

async function init() {
  settings = await window.salaryAPI.getSettings();
  if (!settings) return;
  setMode('icon');
  updateMetrics();
  applyState(SalaryCore.getWorkState(new Date(), settings));
  update(new Date());
  animate();
  slowTimer = setInterval(() => updateMetrics(), 60000);
}

window.addEventListener('beforeunload', () => {
  cancelAnimationFrame(frameId);
  clearInterval(slowTimer);
});

init();
