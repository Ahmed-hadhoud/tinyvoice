const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tinyVoice', {
  onCommand: (cb) => ipcRenderer.on('command', (_ev, payload) => cb(payload)),
  onDownloadProgress: (cb) => ipcRenderer.on('download-progress', (_ev, payload) => cb(payload)),
  getConfig: () => ipcRenderer.invoke('get-config'),
  getWasmBytes: () => ipcRenderer.invoke('get-wasm-bytes'),
  ensureSupportFiles: () => ipcRenderer.invoke('ensure-support-files'),
  ensureLanguageModel: (langCode) => ipcRenderer.invoke('ensure-language-model', langCode),
  mergeDualWords: (arWords, enWords) => ipcRenderer.invoke('merge-dual-words', arWords, enWords),
  reportState: (stateObj) => ipcRenderer.send('state-changed', stateObj),
  submitTranscript: (text) => ipcRenderer.invoke('submit-transcript', text),
  hideOverlay: () => ipcRenderer.send('hide-overlay'),
  showOverlay: () => ipcRenderer.send('show-overlay')
});
