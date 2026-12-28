const { clipboard } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

let vbsPathCache = null;

function getWindowsVbsPath() {
  if (vbsPathCache && fs.existsSync(vbsPathCache)) return vbsPathCache;
  const p = path.join(os.tmpdir(), 'tinyvoice-paste.vbs');
  const script = 'Set WshShell = WScript.CreateObject("WScript.Shell")\r\nWshShell.SendKeys "^v"\r\n';
  fs.writeFileSync(p, script, 'ascii');
  vbsPathCache = p;
  return p;
}

function sendPasteKeystroke() {
  return new Promise((resolve) => {
    const platform = process.platform;
    if (platform === 'win32') {
      try {
        const vbs = getWindowsVbsPath();
        execFile('wscript.exe', ['//B', '//Nologo', vbs], { windowsHide: true, timeout: 2500 }, (err) => {
          resolve(!err);
        });
      } catch (_) {
        resolve(false);
      }
    } else if (platform === 'darwin') {
      execFile(
        'osascript',
        ['-e', 'tell application "System Events" to keystroke "v" using command down'],
        { timeout: 2500 },
        (err) => resolve(!err)
      );
    } else {
      // Linux: try xdotool (X11), then wtype (Wayland)
      execFile('xdotool', ['key', '--clearmodifiers', 'ctrl+v'], { timeout: 2000 }, (err) => {
        if (!err) return resolve(true);
        execFile('wtype', ['-M', 'ctrl', '-k', 'v', '-m', 'ctrl'], { timeout: 2000 }, (err2) => {
          resolve(!err2);
        });
      });
    }
  });
}

async function copyAndPaste(text, autoPaste = true) {
  if (!text || !text.trim()) return { copied: false, pasted: false };
  clipboard.writeText(text);
  if (!autoPaste) return { copied: true, pasted: false };

  // Brief pause so Ctrl+Win release settles before sending Ctrl+V
  await new Promise((r) => setTimeout(r, 90));
  const pasted = await sendPasteKeystroke();
  return { copied: true, pasted };
}

module.exports = {
  copyAndPaste
};
