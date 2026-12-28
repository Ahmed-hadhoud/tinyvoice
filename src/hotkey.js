const { globalShortcut } = require('electron');

class HotkeyManager {
  constructor({ onToggle, onCancel, onStatus }) {
    this.onToggle = onToggle;
    this.onCancel = onCancel;
    this.onStatus = onStatus || (() => {});
    this.ctrlDown = false;
    this.metaDown = false;
    this.comboFired = false;
    this.lastFireAt = 0;
    this.uiohook = null;
    this.mode = 'none';
    this.fallbackAccelerator = 'CommandOrControl+Shift+Space';
  }

  start() {
    try {
      const { uIOhook, UiohookKey } = require('uiohook-napi');
      this.uiohook = uIOhook;

      const isCtrl = (code) => code === UiohookKey.Ctrl || code === UiohookKey.CtrlRight;
      const isMeta = (code) => code === UiohookKey.Meta || code === UiohookKey.MetaRight;

      uIOhook.on('keydown', (e) => {
        if (isCtrl(e.keycode)) this.ctrlDown = true;
        if (isMeta(e.keycode)) this.metaDown = true;

        if (e.keycode === UiohookKey.Escape) {
          this.onCancel();
          return;
        }

        if (this.ctrlDown && this.metaDown && !this.comboFired) {
          const now = Date.now();
          if (now - this.lastFireAt > 350) {
            this.comboFired = true;
            this.lastFireAt = now;
            this.onToggle();
          }
        }
      });

      uIOhook.on('keyup', (e) => {
        if (isCtrl(e.keycode)) this.ctrlDown = false;
        if (isMeta(e.keycode)) this.metaDown = false;
        if (!this.ctrlDown || !this.metaDown) {
          this.comboFired = false;
        }
      });

      uIOhook.start();
      this.mode = 'uiohook';
      const label = process.platform === 'darwin' ? 'Ctrl + Cmd' : process.platform === 'win32' ? 'Ctrl + Win' : 'Ctrl + Super';
      this.onStatus({ mode: 'uiohook', label });
      return { ok: true, label };
    } catch (err) {
      console.warn('uiohook-napi unavailable, falling back to Electron globalShortcut:', err.message);
      const registered = globalShortcut.register(this.fallbackAccelerator, () => {
        this.onToggle();
      });
      this.mode = registered ? 'fallback' : 'none';
      const label = registered ? 'Ctrl + Shift + Space' : 'Tray Menu';
      this.onStatus({ mode: this.mode, label, error: err.message });
      return { ok: registered, label };
    }
  }

  waitForKeysReleased(maxMs = 700) {
    return new Promise((resolve) => {
      if (!this.ctrlDown && !this.metaDown) return resolve();
      const start = Date.now();
      const int = setInterval(() => {
        if ((!this.ctrlDown && !this.metaDown) || Date.now() - start >= maxMs) {
          clearInterval(int);
          resolve();
        }
      }, 25);
    });
  }

  stop() {
    if (this.uiohook) {
      try { this.uiohook.stop(); } catch (_) {}
      this.uiohook = null;
    }
    try { globalShortcut.unregisterAll(); } catch (_) {}
  }
}

module.exports = { HotkeyManager };
