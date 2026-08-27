// main.js - Electron main process
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const SalaryCore = require('./src/salary-core');

// GPU can be disabled explicitly for compatibility: SALARYPET_DISABLE_GPU=1 npm start
if (process.env.SALARYPET_DISABLE_GPU === '1') app.disableHardwareAcceleration();

// ── Constants ───────────────────────────────────────────
const POPUP_WIDTH = 300;
const POPUP_HEIGHT = 404;
const ICON_SIZE = 64;
const SNAP_THRESHOLD = 56; // pixels from edge to trigger snap
const TOAST_WIDTH = 252;
const TOAST_HEIGHT = 62;
const TOAST_DWELL_MS = 2600;
const ENCOURAGEMENT_MIN_MS = 60 * 60 * 1000;
const ENCOURAGEMENT_MAX_MS = 120 * 60 * 1000;
const ENCOURAGEMENTS = Object.freeze([
  '稳住节奏，今天也在一点点变富。',
  '辛苦啦，抬头活动一下肩颈吧。',
  '专注得很好，再坚持一小会儿。',
  '喝口水吧，打工也要照顾好自己。',
  '你今天的每一秒都算数。',
]);

// ── Globals ──────────────────────────────────────────────
let tray = null;
let popupWindow = null;
let settingsWindow = null;
let rewardWindow = null;
let toastWindow = null;
let currentSettings = null;
let iconUpdateTimer = null;
let encouragementTimer = null;
let lunchTimer = null;
let toastDismissTimer = null;
let isQuitting = false;

// Popup interaction state
let popupMode = 'icon';            // 'full' | 'icon'
let lastFullBounds = null;          // Remember position before snapping to icon
let lastIconBounds = null;          // Keep the icon where the user dragged it
let iconDragStart = null;
let moveDebounceTimer = null;       // Debounce for edge-snap detection during drag
let isProgrammaticMove = false;     // Prevent snap detection during setBounds
let hasBeenPositioned = false;      // Track first-time positioning

// ── Settings ─────────────────────────────────────────────
const defaultSettings = {
  monthlySalary: 10000,
  attendanceType: '双休',       // '单休' | '双休' | '大小休'
  workStartTime: '09:00',
  workEndTime: '18:00',
  lunchStartTime: '12:00',
  lunchEndTime: '13:00',
  lunchReminderMinutes: 5,
  bigSmallRest: {
    referenceDate: SalaryCore.getThisMonday(),
    referenceIsDoubleRest: true,      // true = this week is 双休
  },
};

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  const settingsPath = getSettingsPath();
  const backupPath = `${settingsPath}.bak`;
  try {
    if (!fs.existsSync(settingsPath) && fs.existsSync(backupPath)) {
      fs.renameSync(backupPath, settingsPath);
    }
    const raw = fs.readFileSync(settingsPath, 'utf-8');
    const parsed = JSON.parse(raw);
    return SalaryCore.normalizeSettings({
      ...defaultSettings,
      ...parsed,
      bigSmallRest: { ...defaultSettings.bigSmallRest, ...(parsed.bigSmallRest || {}) },
    });
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error('读取设置失败，将使用默认设置：', error.message);
      try {
        const brokenPath = `${settingsPath}.broken-${Date.now()}`;
        fs.copyFileSync(settingsPath, brokenPath);
      } catch {}
    }
    return SalaryCore.normalizeSettings(defaultSettings);
  }
}

function saveSettings(settings) {
  settings = SalaryCore.normalizeSettings(settings);
  // If user re-anchored "this week" via the week-type radio, refresh referenceDate
  // to be the current week's Monday (handles stale reference dates from prior saves).
  if (settings.bigSmallRest && settings.attendanceType === '大小休') {
    settings = {
      ...settings,
      bigSmallRest: {
        ...settings.bigSmallRest,
        referenceDate: SalaryCore.getThisMonday(),
      },
    };
  }
  const settingsPath = getSettingsPath();
  const temporaryPath = `${settingsPath}.tmp`;
  const backupPath = `${settingsPath}.bak`;
  fs.writeFileSync(temporaryPath, JSON.stringify(settings, null, 2), 'utf-8');
  try {
    if (fs.existsSync(backupPath)) fs.unlinkSync(backupPath);
    if (fs.existsSync(settingsPath)) fs.renameSync(settingsPath, backupPath);
    fs.renameSync(temporaryPath, settingsPath);
    if (fs.existsSync(backupPath)) fs.unlinkSync(backupPath);
  } catch (error) {
    if (!fs.existsSync(settingsPath) && fs.existsSync(backupPath)) {
      fs.renameSync(backupPath, settingsPath);
    }
    if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
    throw error;
  }
  currentSettings = settings;
  if (popupWindow && !popupWindow.isDestroyed()) {
    popupWindow.webContents.send('settings-updated', settings);
  }
  updateTrayIcon();
}

// ── Tray Icon Generation ──────────────────────────────────
function createTrayIcon(state) {
  const size = 32;
  const buffer = Buffer.alloc(size * size * 4);
  const cx = size / 2 - 0.5;
  const cy = size / 2 - 0.5;
  const outerR = size / 2 - 1.5;
  const innerR = outerR - 2;

  const colors = {
    working:  { r: 74, g: 222, b: 128 },
    lunch:    { r: 251, g: 191, b: 36 },
    overtime: { r: 248, g: 113, b: 113 },
    before:   { r: 96, g: 165, b: 250 },
    rest:     { r: 156, g: 163, b: 175 },
  };
  const c = colors[state] || colors.rest;
  const dark = { r: 24, g: 24, b: 32 };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const idx = (y * size + x) * 4;

      if (dist <= outerR) {
        if (dist > innerR) {
          buffer[idx] = dark.r;
          buffer[idx + 1] = dark.g;
          buffer[idx + 2] = dark.b;
          buffer[idx + 3] = 255;
        } else {
          const t = dist / innerR;
          buffer[idx] = Math.round(c.r * (0.5 + t * 0.5));
          buffer[idx + 1] = Math.round(c.g * (0.5 + t * 0.5));
          buffer[idx + 2] = Math.round(c.b * (0.5 + t * 0.5));
          buffer[idx + 3] = 255;
        }
        if (dist > outerR - 1) {
          const aa = Math.max(0, Math.min(1, outerR + 0.5 - dist));
          buffer[idx + 3] = Math.round(aa * 255);
        }
      } else if (dist <= outerR + 1) {
        const aa = Math.max(0, Math.min(1, outerR + 0.5 - dist));
        buffer[idx] = dark.r;
        buffer[idx + 1] = dark.g;
        buffer[idx + 2] = dark.b;
        buffer[idx + 3] = Math.round(aa * 255);
      } else {
        buffer[idx + 3] = 0;
      }
    }
  }

  return nativeImage.createFromBuffer(buffer, {
    width: size,
    height: size,
    scaleFactor: 2.0,
  });
}

function getWorkState() {
  if (!currentSettings) return 'rest';
  return SalaryCore.getWorkState(new Date(), currentSettings);
}

function updateTrayIcon() {
  if (!tray) return;
  const state = getWorkState();
  tray.setImage(createTrayIcon(state));
  tray.setToolTip(getToolTip(state));
}

function getToolTip(state) {
  const tips = {
    working: '薪资计数器 - 工作中',
    lunch: '薪资计数器 - 午休中',
    overtime: '薪资计数器 - 加班中',
    before: '薪资计数器 - 等待上班',
    rest: '薪资计数器 - 休息日',
  };
  return tips[state] || tips.rest;
}

// ── Gentle reminders ────────────────────────────────────
function getReminderAnchorBounds() {
  if (popupWindow && !popupWindow.isDestroyed() && popupWindow.isVisible()) {
    return popupWindow.getBounds();
  }
  if (tray) return tray.getBounds();
  const workArea = screen.getPrimaryDisplay().workArea;
  return { x: workArea.x + workArea.width, y: workArea.y + workArea.height, width: 0, height: 0 };
}

function positionToast() {
  if (!toastWindow || toastWindow.isDestroyed()) return;
  const anchor = getReminderAnchorBounds();
  const display = screen.getDisplayNearestPoint({
    x: anchor.x + Math.round(anchor.width / 2),
    y: anchor.y + Math.round(anchor.height / 2),
  });
  const workArea = display.workArea;
  const gap = 10;
  let x = anchor.x + anchor.width + gap;
  let y = anchor.y + Math.round((anchor.height - TOAST_HEIGHT) / 2);

  if (x + TOAST_WIDTH > workArea.x + workArea.width) {
    x = anchor.x - TOAST_WIDTH - gap;
  }
  if (x < workArea.x) {
    x = Math.min(Math.max(anchor.x, workArea.x), workArea.x + workArea.width - TOAST_WIDTH);
    y = anchor.y - TOAST_HEIGHT - gap;
  }
  y = Math.min(Math.max(y, workArea.y), workArea.y + workArea.height - TOAST_HEIGHT);
  toastWindow.setPosition(Math.round(x), Math.round(y), false);
}

function showReminder(message, tone = 'encourage') {
  if (isQuitting || !message) return;
  clearTimeout(toastDismissTimer);
  if (toastWindow && !toastWindow.isDestroyed()) {
    toastWindow.destroy();
  }

  const toastFile = path.join(__dirname, 'src', 'toast.html');
  const reminderWindow = new BrowserWindow({
    width: TOAST_WIDTH,
    height: TOAST_HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  toastWindow = reminderWindow;
  secureWebContents(reminderWindow, toastFile);
  reminderWindow.loadFile(toastFile, { query: { message, tone } });
  reminderWindow.once('ready-to-show', () => {
    if (reminderWindow.isDestroyed()) return;
    positionToast();
    reminderWindow.showInactive();
    toastDismissTimer = setTimeout(() => {
      if (!reminderWindow.isDestroyed()) reminderWindow.close();
    }, TOAST_DWELL_MS);
  });
  reminderWindow.on('closed', () => {
    if (toastWindow === reminderWindow) toastWindow = null;
  });
}

function scheduleEncouragement() {
  clearTimeout(encouragementTimer);
  const delay = ENCOURAGEMENT_MIN_MS
    + Math.floor(Math.random() * (ENCOURAGEMENT_MAX_MS - ENCOURAGEMENT_MIN_MS + 1));
  encouragementTimer = setTimeout(() => {
    if (getWorkState() === 'working') {
      const message = ENCOURAGEMENTS[Math.floor(Math.random() * ENCOURAGEMENTS.length)];
      showReminder(message);
    }
    scheduleEncouragement();
  }, delay);
}

function scheduleLunchReminder() {
  clearTimeout(lunchTimer);
  if (!currentSettings) return;
  const now = new Date();
  const nextLunch = new Date(now);
  const lunchMinutes = SalaryCore.timeToMinutes(currentSettings.lunchStartTime)
    - currentSettings.lunchReminderMinutes;
  nextLunch.setHours(Math.floor(lunchMinutes / 60), lunchMinutes % 60, 0, 0);
  if (nextLunch <= now) nextLunch.setDate(nextLunch.getDate() + 1);
  lunchTimer = setTimeout(() => {
    const lunchDate = new Date();
    if (currentSettings && SalaryCore.isWorkingDay(lunchDate, currentSettings)) {
      showReminder(`${currentSettings.lunchReminderMinutes} 分钟后午休，记得按时吃饭。`, 'lunch');
    }
    scheduleLunchReminder();
  }, nextLunch.getTime() - now.getTime());
}

// ── Popup Window ─────────────────────────────────────────
function createPopupWindow() {
  const popupFile = path.join(__dirname, 'src', 'popup.html');
  popupWindow = new BrowserWindow({
    width: POPUP_WIDTH,
    height: POPUP_HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    fullscreenable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload-popup.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  secureWebContents(popupWindow, popupFile);
  popupWindow.loadFile(popupFile);
  popupWindow.setIgnoreMouseEvents(false);

  // Send latest settings once the page finishes loading
  popupWindow.webContents.on('did-finish-load', () => {
    if (currentSettings) {
      popupWindow.webContents.send('settings-updated', currentSettings);
    }
    popupWindow.webContents.send('mode-changed', popupMode);
  });

  popupWindow.on('blur', () => {
    if (!isQuitting && popupMode === 'full') collapseToIcon();
  });

  // Edge-snap detection: debounce move events, check proximity on drag stop
  popupWindow.on('move', () => {
    if (popupMode === 'icon' || isProgrammaticMove) return;
    clearTimeout(moveDebounceTimer);
    moveDebounceTimer = setTimeout(() => {
      checkEdgeSnap();
    }, 350);
  });

  // Prevent close, just hide
  popupWindow.on('close', (e) => {
    if (isQuitting) return;
    e.preventDefault();
    popupWindow.hide();
  });

  return popupWindow;
}

function positionPopup() {
  if (!popupWindow) return;
  const workArea = screen.getPrimaryDisplay().workArea;
  popupWindow.setPosition(
    workArea.x + workArea.width - POPUP_WIDTH - 8,
    workArea.y + workArea.height - POPUP_HEIGHT - 4
  );
}

function positionInitialIcon() {
  if (!popupWindow) return;
  const workArea = screen.getPrimaryDisplay().workArea;
  lastIconBounds = {
    x: workArea.x + workArea.width - ICON_SIZE - 18,
    y: workArea.y + workArea.height - ICON_SIZE - 18,
    width: ICON_SIZE,
    height: ICON_SIZE,
  };
  popupWindow.setBounds(lastIconBounds);
  hasBeenPositioned = true;
}

function togglePopup() {
  if (!popupWindow) return;

  if (!hasBeenPositioned) positionInitialIcon();
  if (popupMode === 'full') collapseToIcon();

  popupWindow.show();
  popupWindow.setAlwaysOnTop(true, 'screen-saver');

  // Push latest settings to the popup (in case it missed the update while hidden)
  if (currentSettings) {
    popupWindow.webContents.send('settings-updated', currentSettings);
  }
}

// ── Edge Snap (full → icon) ─────────────────────────────
function checkEdgeSnap() {
  if (!popupWindow || !popupWindow.isVisible() || popupMode === 'icon') return;

  const bounds = popupWindow.getBounds();
  const display = screen.getDisplayNearestPoint({
    x: bounds.x + Math.round(bounds.width / 2),
    y: bounds.y + Math.round(bounds.height / 2),
  });
  const workArea = display.workArea;

  const nearLeft   = bounds.x - workArea.x < SNAP_THRESHOLD;
  const nearRight  = (workArea.x + workArea.width) - (bounds.x + bounds.width) < SNAP_THRESHOLD;
  const nearTop    = bounds.y - workArea.y < SNAP_THRESHOLD;
  const nearBottom = (workArea.y + workArea.height) - (bounds.y + bounds.height) < SNAP_THRESHOLD;

  if (nearLeft || nearRight || nearTop || nearBottom) {
    snapToIcon(bounds, workArea, { nearLeft, nearRight, nearTop, nearBottom });
  }
}

function snapToIcon(bounds, workArea, edges) {
  popupMode = 'icon';
  lastFullBounds = { ...bounds };

  // Snap to nearest edge
  let iconX = bounds.x;
  let iconY = bounds.y;

  if (edges.nearLeft) {
    iconX = workArea.x + 8;
  } else if (edges.nearRight) {
    iconX = workArea.x + workArea.width - ICON_SIZE - 8;
  }

  if (edges.nearTop) {
    iconY = workArea.y + 8;
  } else if (edges.nearBottom) {
    iconY = workArea.y + workArea.height - ICON_SIZE - 8;
  }

  isProgrammaticMove = true;
  lastIconBounds = {
    x: Math.round(iconX),
    y: Math.round(iconY),
    width: ICON_SIZE,
    height: ICON_SIZE,
  };
  popupWindow.setBounds(lastIconBounds);
  setTimeout(() => { isProgrammaticMove = false; }, 200);

  // Notify renderer to switch to icon mode UI
  popupWindow.webContents.send('mode-changed', 'icon');
}

// ── Collapse (full → icon at current position) ───────────
function collapseToIcon() {
  if (!popupWindow || !popupWindow.isVisible() || popupMode === 'icon') return;

  const bounds = popupWindow.getBounds();
  popupMode = 'icon';
  lastFullBounds = { ...bounds };
  const display = screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y });
  const workArea = display.workArea;
  if (!lastIconBounds) {
    lastIconBounds = {
      x: Math.min(Math.max(bounds.x + bounds.width - ICON_SIZE, workArea.x), workArea.x + workArea.width - ICON_SIZE),
      y: Math.min(Math.max(bounds.y, workArea.y), workArea.y + workArea.height - ICON_SIZE),
      width: ICON_SIZE,
      height: ICON_SIZE,
    };
  }

  isProgrammaticMove = true;
  popupWindow.setBounds(lastIconBounds);
  setTimeout(() => { isProgrammaticMove = false; }, 200);

  popupWindow.webContents.send('mode-changed', 'icon');
}

// ── Expand (icon → full) ─────────────────────────────────
function expandToFull() {
  if (popupMode !== 'icon') return;
  popupMode = 'full';

  const iconBounds = popupWindow.getBounds();
  lastIconBounds = { ...iconBounds };
  const restoreBounds = {
    x: iconBounds.x + iconBounds.width - POPUP_WIDTH,
    y: iconBounds.y,
  };
  const display = screen.getDisplayNearestPoint({
    x: restoreBounds.x ?? 0,
    y: restoreBounds.y ?? 0,
  });
  const workArea = display.workArea;
  const restoredX = Math.min(
    Math.max(restoreBounds.x ?? workArea.x, workArea.x),
    workArea.x + workArea.width - POPUP_WIDTH
  );
  const restoredY = Math.min(
    Math.max(restoreBounds.y ?? workArea.y, workArea.y),
    workArea.y + workArea.height - POPUP_HEIGHT
  );

  isProgrammaticMove = true;
  popupWindow.setBounds({
    x: Math.round(restoredX),
    y: Math.round(restoredY),
    width: POPUP_WIDTH,
    height: POPUP_HEIGHT,
  });
  setTimeout(() => { isProgrammaticMove = false; }, 200);

  // Notify renderer to switch back to full mode UI
  popupWindow.webContents.send('mode-changed', 'full');
}

// ── Settings Window ──────────────────────────────────────
function createSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 400,
    height: 566,
    useContentSize: true,
    frame: true,
    transparent: false,
    resizable: false,
    show: true,
    title: '薪资计数器设置',
    webPreferences: {
      preload: path.join(__dirname, 'preload-settings.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const settingsFile = path.join(__dirname, 'src', 'settings.html');
  secureWebContents(settingsWindow, settingsFile);
  settingsWindow.loadFile(settingsFile);
  settingsWindow.setMenuBarVisibility(false);

  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

// ── Reward Window ────────────────────────────────────────
function createRewardWindow() {
  if (rewardWindow && !rewardWindow.isDestroyed()) {
    rewardWindow.show();
    rewardWindow.focus();
    return;
  }

  rewardWindow = new BrowserWindow({
    width: 360,
    height: 520,
    frame: true,
    transparent: false,
    resizable: false,
    show: true,
    title: '打赏作者',
    webPreferences: {
      preload: path.join(__dirname, 'preload-reward.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const rewardFile = path.join(__dirname, 'src', 'reward.html');
  secureWebContents(rewardWindow, rewardFile);
  rewardWindow.loadFile(rewardFile);
  rewardWindow.setMenuBarVisibility(false);

  rewardWindow.on('closed', () => {
    rewardWindow = null;
  });
}

function secureWebContents(window, allowedFile) {
  const allowedUrl = pathToFileURL(allowedFile).toString();
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== allowedUrl) event.preventDefault();
  });
}

function getRewardImagePath() {
  // Support png, jpg, jpeg formats — first match wins
  const exts = ['.png', '.jpg', '.jpeg'];
  for (const ext of exts) {
    const imagePath = path.join(__dirname, 'assets', 'reward-qr' + ext);
    if (fs.existsSync(imagePath)) {
      // Convert to file:// URL for the renderer process (Windows path → forward slashes)
      return 'file:///' + imagePath.replace(/\\/g, '/');
    }
  }
  return null;
}

// ── Tray Setup ───────────────────────────────────────────
function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'tray-icon.png');
  let trayIcon;

  if (fs.existsSync(iconPath)) {
    trayIcon = nativeImage.createFromPath(iconPath);
    trayIcon.setTemplateImage(false);
  } else {
    trayIcon = createTrayIcon('working');
  }

  tray = new Tray(trayIcon);
  tray.setToolTip('薪资计数器');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '设置...',
      click: () => createSettingsWindow(),
    },
    {
      label: '打赏作者',
      click: () => createRewardWindow(),
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        isQuitting = true;
        clearInterval(iconUpdateTimer);
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);

  // Left-click: toggle popup
  tray.on('click', () => {
    togglePopup();
  });
}

// ── IPC Handlers ─────────────────────────────────────────
function setupIPC() {
  ipcMain.handle('get-settings', (event) => {
    assertTrustedSender(event);
    return currentSettings;
  });

  ipcMain.handle('save-settings', (event, settings) => {
    assertTrustedSender(event, 'settings.html');
    saveSettings(settings);
    scheduleLunchReminder();
    return true;
  });

  // Popup: close button collapses back to the icon
  ipcMain.on('close-popup', (event) => {
    if (!isPopupSender(event)) return;
    if (popupWindow && !popupWindow.isDestroyed()) {
      collapseToIcon();
    }
  });

  // Popup: expand from icon mode back to full mode
  ipcMain.on('expand-from-icon', (event) => {
    if (!isPopupSender(event)) return;
    expandToFull();
  });

  // Popup: collapse to icon (clicking blank space)
  ipcMain.on('collapse-to-icon', (event) => {
    if (!isPopupSender(event)) return;
    collapseToIcon();
  });

  ipcMain.on('icon-drag-start', (event) => {
    if (!isPopupSender(event) || popupMode !== 'icon') return;
    iconDragStart = { cursor: screen.getCursorScreenPoint(), bounds: popupWindow.getBounds() };
  });

  ipcMain.on('icon-drag-move', (event) => {
    if (!isPopupSender(event) || !iconDragStart || popupMode !== 'icon') return;
    const cursor = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    const area = display.workArea;
    const x = Math.min(Math.max(iconDragStart.bounds.x + cursor.x - iconDragStart.cursor.x, area.x), area.x + area.width - ICON_SIZE);
    const y = Math.min(Math.max(iconDragStart.bounds.y + cursor.y - iconDragStart.cursor.y, area.y), area.y + area.height - ICON_SIZE);
    lastIconBounds = { x: Math.round(x), y: Math.round(y), width: ICON_SIZE, height: ICON_SIZE };
    popupWindow.setBounds(lastIconBounds);
  });

  ipcMain.on('icon-drag-end', (event, wasDragged) => {
    if (!isPopupSender(event)) return;
    iconDragStart = null;
    if (!wasDragged) expandToFull();
  });

  // Reward window: get QR code image path
  ipcMain.handle('get-reward-image-path', (event) => {
    assertTrustedSender(event, 'reward.html');
    return getRewardImagePath();
  });
}

function senderFile(event) {
  try {
    const url = new URL(event.senderFrame.url);
    return url.protocol === 'file:' ? path.basename(decodeURIComponent(url.pathname)) : '';
  } catch {
    return '';
  }
}

function assertTrustedSender(event, expectedFile) {
  const file = senderFile(event);
  if (!file || (expectedFile && file !== expectedFile)) throw new Error('拒绝未授权的窗口请求');
}

function isPopupSender(event) {
  return senderFile(event) === 'popup.html';
}

// ── Single Instance Lock ─────────────────────────────────
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    // Someone tried to launch a second instance — focus existing popup
    if (popupWindow && !popupWindow.isDestroyed()) {
      if (!popupWindow.isVisible()) popupWindow.show();
      popupWindow.focus();
    }
  });

  // ── App Lifecycle ────────────────────────────────────────
  app.whenReady().then(() => {
  currentSettings = loadSettings();

  popupWindow = createPopupWindow();
  positionInitialIcon();
  popupWindow.showInactive();
  createTray();
  setupIPC();

  // Update tray icon every 10 seconds
  iconUpdateTimer = setInterval(() => {
    updateTrayIcon();
  }, 10000);

  updateTrayIcon();
  scheduleEncouragement();
  scheduleLunchReminder();
  if (process.argv.includes('--test-reminder')) {
    setTimeout(() => showReminder('提醒气泡运行正常。'), 800);
  }

  // Prevent app from quitting when all windows close (keep tray running)
  app.on('window-all-closed', (e) => {
    e.preventDefault();
  });
});

  app.on('before-quit', () => {
    isQuitting = true;
    clearInterval(iconUpdateTimer);
    clearTimeout(encouragementTimer);
    clearTimeout(lunchTimer);
    clearTimeout(toastDismissTimer);
  });
}
