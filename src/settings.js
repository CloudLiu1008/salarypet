'use strict';
const $ = (id) => document.getElementById(id);
const monthlySalary = $('monthlySalary');
const workStartTime = $('workStartTime');
const workEndTime = $('workEndTime');
const lunchStartTime = $('lunchStartTime');
const lunchEndTime = $('lunchEndTime');
const bigSmallRestGroup = $('bigSmallRestGroup');
const saveBtn = $('saveBtn');
const toast = $('toast');

function selected(name, fallback) {
  return document.querySelector(`input[name="${name}"]:checked`)?.value || fallback;
}

function draftSettings(salaryFallback = 1) {
  return SalaryCore.normalizeSettings({
    monthlySalary: Number(monthlySalary.value) || salaryFallback,
    attendanceType: selected('attendanceType', '双休'),
    workStartTime: workStartTime.value || '09:00',
    workEndTime: workEndTime.value || '18:00',
    lunchStartTime: lunchStartTime.value || '12:00',
    lunchEndTime: lunchEndTime.value || '13:00',
    lunchReminderMinutes: Number(selected('lunchReminderMinutes', '5')),
    bigSmallRest: {
      referenceDate: SalaryCore.getThisMonday(),
      referenceIsDoubleRest: selected('weekType', 'double') === 'double',
    },
  });
}

function setError(input, message = '') {
  input.toggleAttribute('aria-invalid', Boolean(message));
  const target = $(`${input.id}Error`);
  if (target) target.textContent = message;
}

function updatePreview() {
  try {
    const value = draftSettings();
    const metrics = SalaryCore.getSalaryMetrics(new Date(), value);
    $('previewWorkHours').textContent = `${(metrics.workSeconds / 3600).toFixed(1)}h`;
    $('previewWorkDays').textContent = `${metrics.workingDays} 天`;
    $('previewSalaryPerSec').textContent = `¥${(Number(monthlySalary.value) ? metrics.salaryPerSecond : 0).toFixed(4)}`;
    $('previewDailySalary').textContent = `¥${(Number(monthlySalary.value) ? metrics.dailySalary : 0).toFixed(0)}`;
    setError(workEndTime);
  } catch (error) {
    $('previewWorkHours').textContent = '--';
    $('previewSalaryPerSec').textContent = '--';
    $('previewDailySalary').textContent = '--';
    setError(workEndTime, error.message);
  }
}

function toggleBigSmall() {
  bigSmallRestGroup.hidden = selected('attendanceType', '双休') !== '大小休';
  updatePreview();
}

document.querySelectorAll('input').forEach((input) => {
  input.addEventListener('input', updatePreview);
  input.addEventListener('change', input.name === 'attendanceType' ? toggleBigSmall : updatePreview);
});

function showToast(message, state = 'success') {
  toast.textContent = message;
  toast.dataset.state = state;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 1800);
}

saveBtn.addEventListener('click', async () => {
  const salary = Number(monthlySalary.value);
  if (!Number.isFinite(salary) || salary <= 0) {
    setError(monthlySalary, '请输入大于 0 的月薪');
    monthlySalary.focus();
    return;
  }
  setError(monthlySalary);
  try {
    const value = draftSettings();
    saveBtn.disabled = true;
    saveBtn.textContent = '保存中…';
    await window.settingsAPI.saveSettings(value);
    showToast('设置已保存');
  } catch (error) {
    setError(workEndTime, error.message);
    showToast(error.message, 'error');
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = '保存设置';
  }
});

async function init() {
  const value = await window.settingsAPI.getSettings();
  monthlySalary.value = value?.monthlySalary ?? 10000;
  workStartTime.value = value?.workStartTime || '09:00';
  workEndTime.value = value?.workEndTime || '18:00';
  lunchStartTime.value = value?.lunchStartTime || '12:00';
  lunchEndTime.value = value?.lunchEndTime || '13:00';
  document.querySelector(`input[name="attendanceType"][value="${value?.attendanceType || '双休'}"]`)?.click();
  const currentWeekIsDouble = value?.attendanceType === '大小休'
    ? SalaryCore.isDoubleRestWeek(new Date(), value)
    : true;
  document.querySelector(`input[name="weekType"][value="${currentWeekIsDouble ? 'double' : 'single'}"]`)?.click();
  document.querySelector(`input[name="lunchReminderMinutes"][value="${value?.lunchReminderMinutes || 5}"]`)?.click();
  toggleBigSmall();
}
init();
