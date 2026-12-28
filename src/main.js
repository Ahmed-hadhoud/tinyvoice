const { app, BrowserWindow, Tray, Menu, ipcMain, screen, clipboard, nativeImage, session } = require('electron');
const fs = require('fs');
const path = require('path');
const { LANGUAGES, SUPPORT_FILES, getLanguageInfo, ensureModelFile } = require('./models');
const { mergeArabicAndEnglish, wordsToText } = require('./code-switch-merger');
const { HotkeyManager } = require('./hotkey');
const { copyAndPaste } = require('./paster');

// Prevent multiple instances
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

let overlayWin = null;
let tray = null;
let hotkeyManager = null;

let config = {
  lang: 'ar-EG+en',
  autoPaste: true,
  openAtLogin: false
};
let currentState = 'booting';
let hotkeyLabel = process.platform === 'darwin' ? 'Ctrl + Cmd' : process.platform === 'win32' ? 'Ctrl + Win' : 'Ctrl + Super';
let lastTranscript = '';

function getConfigPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function getModelsDir() {
  return path.join(app.getPath('userData'), 'models');
}

function loadConfig() {
  try {
    const p = getConfigPath();
    if (fs.existsSync(p)) {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      config = { ...config, ...parsed };
    }
  } catch (_) {}
}

function saveConfig() {
  try {
    fs.writeFileSync(getConfigPath(), JSON.stringify(config, null, 2), 'utf8');
  } catch (_) {}
}

function assetPath(name) {
  return path.join(__dirname, '..', 'assets', name);
}

function wasmDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'tinyasr');
  }
  return path.join(__dirname, '..', 'vendor', 'tinyasr');
}

function trayIconForState(st) {
  let file = 'tray-idle.png';
  if (st === 'recording') file = 'tray-recording.png';
  else if (st === 'processing' || st === 'downloading') file = 'tray-processing.png';
  else if (st === 'done') file = 'tray-done.png';
  const img = nativeImage.createFromPath(assetPath(file));
  return process.platform === 'darwin' ? img.resize({ width: 18, height: 18 }) : img;
}

function positionOverlay() {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  const point = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(point) || screen.getPrimaryDisplay();
  const area = display.workArea;
  const [w, h] = overlayWin.getSize();
  const x = Math.round(area.x + (area.width - w) / 2);
  const y = Math.round(area.y + area.height - h - 18);
  overlayWin.setPosition(x, y, false);
}

function createOverlayWindow() {
  overlayWin = new BrowserWindow({
    width: 580,
    height: 112,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWin.setIgnoreMouseEvents(true);
  overlayWin.loadFile(path.join(__dirname, 'overlay.html'));
  positionOverlay();
}

function sendToOverlay(payload) {
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.webContents.send('command', payload);
  }
}

function rebuildTrayMenu() {
  if (!tray) return;
  const langInfo = getLanguageInfo(config.lang);
  const stateLabelMap = {
    booting: 'جاري التشغيل...',
    downloading: 'جاري تحميل الموديل...',
    ready: 'جاهز (Ready)',
    recording: '🔴 بيسجّل الآن...',
    processing: '⏳ جاري التحويل...',
    done: '✅ تم (Done)',
    error: '⚠️ خطأ'
  };

  const langSubmenu = LANGUAGES.map((l) => ({
    label: l.label,
    type: 'radio',
    checked: config.lang === l.code,
    click: () => {
      config.lang = l.code;
      saveConfig();
      rebuildTrayMenu();
      sendToOverlay({ type: 'set-lang', lang: l.code, label: l.label });
    }
  }));

  const template = [
    { label: `TinyVoice — ${stateLabelMap[currentState] || 'Ready'}`, enabled: false },
    { label: `الاختصار: ${hotkeyLabel}`, enabled: false },
    { type: 'separator' },
    {
      label: currentState === 'recording' ? `إيقاف التسجيل (${hotkeyLabel})` : `ابدأ التسجيل (${hotkeyLabel})`,
      click: () => sendToOverlay({ type: 'toggle' })
    },
    {
      label: `اللغة / اللهجة: ${langInfo.code}`,
      submenu: langSubmenu
    },
    { type: 'separator' },
    {
      label: lastTranscript
        ? `نسخ آخر نص: "${lastTranscript.slice(0, 28)}${lastTranscript.length > 28 ? '…' : ''}"`
        : 'نسخ آخر نص (لا يوجد بعد)',
      enabled: Boolean(lastTranscript),
      click: () => {
        if (lastTranscript) clipboard.writeText(lastTranscript);
      }
    },
    {
      label: 'لصق تلقائي بعد التسجيل (Auto-Paste)',
      type: 'checkbox',
      checked: config.autoPaste,
      click: (item) => {
        config.autoPaste = item.checked;
        saveConfig();
      }
    },
    {
      label: 'تشغيل تلقائي مع الجهاز (Start at Login)',
      type: 'checkbox',
      checked: config.openAtLogin,
      click: (item) => {
        config.openAtLogin = item.checked;
        saveConfig();
        try {
          app.setLoginItemSettings({ openAtLogin: config.openAtLogin });
        } catch (_) {}
      }
    },
    { type: 'separator' },
    {
      label: 'خروج (Quit)',
      click: () => {
        app.isQuitting = true;
        app.quit();
      }
    }
  ];

  tray.setContextMenu(Menu.buildFromTemplate(template));
  tray.setToolTip(`TinyVoice (${langInfo.code}) • ${hotkeyLabel}`);
}

function createTray() {
  tray = new Tray(trayIconForState('booting'));
  tray.on('click', () => {
    sendToOverlay({ type: 'toggle' });
  });
  rebuildTrayMenu();
}

function setupIpc() {
  ipcMain.handle('get-config', () => ({
    ...config,
    hotkeyLabel
  }));

  ipcMain.handle('get-wasm-bytes', () => {
    const dir = wasmDir();
    const stdPath = path.join(dir, 'tinyasr.wasm');
    const relPath = path.join(dir, 'tinyasr-relaxed.wasm');
    const standard = fs.readFileSync(stdPath);
    const relaxed = fs.existsSync(relPath) ? fs.readFileSync(relPath) : null;
    return { standard, relaxed };
  });

  ipcMain.handle('ensure-support-files', async () => {
    const modelsDir = getModelsDir();
    const sendProg = (file) => (received, total) => {
      if (overlayWin && !overlayWin.isDestroyed()) {
        overlayWin.webContents.send('download-progress', { file, received, total });
      }
    };
    const vad = await ensureModelFile(modelsDir, SUPPORT_FILES[0].file, sendProg(SUPPORT_FILES[0].file));
    let para = null;
    try {
      para = await ensureModelFile(modelsDir, SUPPORT_FILES[1].file, sendProg(SUPPORT_FILES[1].file));
    } catch (_) {
      para = null;
    }
    return { vad, para };
  });

  ipcMain.handle('ensure-language-model', async (_ev, langCode) => {
    const lang = getLanguageInfo(langCode || config.lang);
    const modelsDir = getModelsDir();
    const sendProg = (file) => (received, total) => {
      if (overlayWin && !overlayWin.isDestroyed()) {
        overlayWin.webContents.send('download-progress', { file, received, total });
      }
    };
    const bytes = await ensureModelFile(modelsDir, lang.file, sendProg(lang.file));
    let secondaryBytes = null;
    if (lang.dual && lang.secondaryFile) {
      secondaryBytes = await ensureModelFile(modelsDir, lang.secondaryFile, sendProg(lang.secondaryFile));
    }
    return { lang, bytes, secondaryBytes };
  });

  ipcMain.handle('merge-dual-words', (_ev, arWords, enWords) => {
    const merged = mergeArabicAndEnglish(arWords, enWords);
    return wordsToText(merged);
  });

  ipcMain.on('state-changed', (_ev, { state, text }) => {
    currentState = state;
    if (process.argv.includes('--smoke-test')) {
      console.log('[SMOKE] state:', state, text || '');
      if (state === 'ready') {
        console.log('[SMOKE] PASS: TinyVoice initialized ar-EG & hotkey:', hotkeyLabel);
        setTimeout(() => app.quit(), 300);
      } else if (state === 'error') {
        console.error('[SMOKE] FAIL:', text);
        setTimeout(() => app.exit(1), 300);
      }
    }
    if (tray) {
      tray.setImage(trayIconForState(state));
      rebuildTrayMenu();
    }
  });

  ipcMain.on('show-overlay', () => {
    if (!overlayWin || overlayWin.isDestroyed()) return;
    positionOverlay();
    if (!overlayWin.isVisible()) {
      overlayWin.showInactive();
    }
  });

  ipcMain.on('hide-overlay', () => {
    if (overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible()) {
      overlayWin.hide();
    }
  });

  ipcMain.handle('submit-transcript', async (_ev, text) => {
    lastTranscript = text;
    rebuildTrayMenu();
    if (hotkeyManager) {
      await hotkeyManager.waitForKeysReleased(700);
    }
    return await copyAndPaste(text, config.autoPaste);
  });
}

app.whenReady().then(() => {
  if (process.platform === 'darwin' && app.dock) {
    app.dock.hide();
  }

  // Automatically grant microphone permission to our local Electron renderer
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'audioCapture') {
      return callback(true);
    }
    callback(false);
  });

  loadConfig();
  setupIpc();
  createOverlayWindow();
  createTray();

  hotkeyManager = new HotkeyManager({
    onToggle: () => sendToOverlay({ type: 'toggle' }),
    onCancel: () => {
      if (currentState === 'recording') {
        sendToOverlay({ type: 'cancel' });
      }
    },
    onStatus: ({ label }) => {
      hotkeyLabel = label;
      rebuildTrayMenu();
      sendToOverlay({ type: 'hotkey-label', label });
    }
  });
  hotkeyManager.start();
});

app.on('window-all-closed', (e) => {
  e.preventDefault(); // Stay running in system tray
});

app.on('before-quit', () => {
  if (hotkeyManager) hotkeyManager.stop();
});
