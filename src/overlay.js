const pillEl = document.getElementById('pill');
const indicatorEl = document.getElementById('indicator');
const titleEl = document.getElementById('title');
const timerEl = document.getElementById('timer');
const previewEl = document.getElementById('preview');
const progressFillEl = document.getElementById('progressFill');
const badgeEl = document.getElementById('badge');
const waveBars = Array.from(document.querySelectorAll('#wave .bar'));

let chosenWasmBytes = null;
let supportVadBytes = null;
let supportParaBytes = null;

let worker = null;
let secondaryWorker = null;
let engineReady = false;

let currentLangCode = 'ar-EG+en';
let activePrimaryLang = 'ar-EG';
let activePrimaryFile = 'ar.tzf';
let activeSecondaryLang = 'en';
let activeSecondaryFile = 'en-ru-uk.tzf';
let isDualMode = true;
let hotkeyLabel = 'Ctrl + Win';

const loadedPrimaryModels = new Set();
const loadedSecondaryModels = new Set();

let recording = null;
let hideTimeout = null;

let committedWords = [];
let openWords = [];
let tailWords = [];

let secCommittedWords = [];
let secOpenWords = [];
let secTailWords = [];

function clearHideTimer() {
  if (hideTimeout) {
    clearTimeout(hideTimeout);
    hideTimeout = null;
  }
}

function scheduleHide(ms) {
  clearHideTimer();
  hideTimeout = setTimeout(() => {
    pillEl.classList.remove('visible');
    setTimeout(() => {
      if (!pillEl.classList.contains('visible')) {
        window.tinyVoice.hideOverlay();
      }
    }, 210);
  }, ms);
}

function setIndicator(kind) {
  if (kind === 'recording') indicatorEl.innerHTML = '<div class="dot-rec"></div>';
  else if (kind === 'processing' || kind === 'downloading') indicatorEl.innerHTML = '<div class="spinner"></div>';
  else if (kind === 'done') indicatorEl.innerHTML = '<div class="icon-check">✓</div>';
  else if (kind === 'error') indicatorEl.innerHTML = '<div class="icon-err">!</div>';
  else indicatorEl.innerHTML = '<div class="icon-ready"></div>';
}

function updateUI(nextState, { title, preview = '', badge = null, progress = null, autoHideMs = null } = {}) {
  clearHideTimer();
  window.tinyVoice.showOverlay();
  pillEl.className = `pill visible state-${nextState}`;
  setIndicator(nextState);
  if (title !== undefined) titleEl.textContent = title;
  if (preview) {
    previewEl.textContent = preview;
    previewEl.classList.add('has-text');
  } else {
    previewEl.textContent = '';
    previewEl.classList.remove('has-text');
  }
  if (badge !== null) badgeEl.textContent = badge;
  if (progress !== null) {
    progressFillEl.style.width = `${Math.max(0, Math.min(100, progress))}%`;
  }
  window.tinyVoice.reportState({ state: nextState, text: title });
  if (autoHideMs) scheduleHide(autoHideMs);
}

function wordsToText(ws) {
  let out = '';
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (!w || !w.text) continue;
    if (w.text === '\n' || w.text === '\n\n') {
      out += w.text;
    } else {
      out += (out.length > 0 && !out.endsWith('\n') && !w.join ? ' ' : '') + w.text;
    }
  }
  return out.trim();
}

function getLivePreview() {
  const all = [...committedWords, ...openWords, ...tailWords];
  const txt = wordsToText(all);
  if (txt.length > 72) return '…' + txt.slice(-70);
  return txt;
}

function updateWave(rms) {
  const level = Math.min(1, Math.sqrt(rms) * 4.5);
  const weights = [0.55, 0.85, 1.0, 0.8, 0.5];
  for (let i = 0; i < waveBars.length; i++) {
    const jitter = 0.78 + Math.random() * 0.44;
    const h = Math.max(4, Math.round(4 + level * 18 * weights[i] * jitter));
    waveBars[i].style.height = `${h}px`;
  }
}

function formatTimer(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

async function openMic(raw, onChunk) {
  const constraints = raw
    ? { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }
    : { audio: true };
  const stream = await navigator.mediaDevices.getUserMedia(constraints);
  const ctx = new AudioContext();
  const procSrc = `class P extends AudioWorkletProcessor{
    constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}
    process(i){
      const c=i[0][0];if(!c)return true;
      const r=this.r,n=c.length,x=new Float32Array(n);
      for(let j=0;j<n;j++){
        const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];
        x[j]=r>=2?(a+b+d)/3:b;
      }
      let t=this.t;
      while(t<n-1){
        const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];
        this.o.push(a+(x[k+1]-a)*f);
        t+=r;
      }
      this.t=t-n;this.p=c[n-1];this.q=x[n-1];
      if(this.o.length>=640){
        const o=Float32Array.from(this.o);
        this.o=[];
        this.port.postMessage(o,[o.buffer]);
      }
      return true;
    }
  }
  registerProcessor("tinyvoice-proc",P);`;

  const blobUrl = URL.createObjectURL(new Blob([procSrc], { type: 'text/javascript' }));
  try {
    await ctx.audioWorklet.addModule(blobUrl);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }

  const src = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'tinyvoice-proc');
  node.port.onmessage = (ev) => onChunk(ev.data);
  src.connect(node);
  if (ctx.state === 'suspended') await ctx.resume();
  return { stream, ctx };
}

function closeMic(rec) {
  if (!rec) return;
  if (rec.timerInt) clearInterval(rec.timerInt);
  try { rec.stream.getTracks().forEach((t) => t.stop()); } catch (_) {}
  try { rec.ctx.close(); } catch (_) {}
}

function createWorkerInstance(isSecondary) {
  const w = new Worker('./asr-worker.js');
  const loadResolvers = {};
  let stopRes = null;

  const readyPromise = new Promise((resolve, reject) => {
    w.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'ready') {
        resolve();
      } else if (m.type === 'model-loaded') {
        const r = loadResolvers[m.file];
        if (r) {
          delete loadResolvers[m.file];
          r.resolve();
        }
      } else if (m.type === 'events') {
        for (const e of m.ev) {
          if (!isSecondary) {
            if (e.type === 'commit') {
              committedWords.push(...e.words);
              openWords = [];
              tailWords = [];
            } else if (e.type === 'replace') {
              committedWords = [...e.words];
              openWords = [];
              tailWords = [];
            } else if (e.type === 'partial') {
              openWords = e.open || [];
              tailWords = e.tail || [];
            }
          } else {
            if (e.type === 'commit') {
              secCommittedWords.push(...e.words);
              secOpenWords = [];
              secTailWords = [];
            } else if (e.type === 'replace') {
              secCommittedWords = [...e.words];
              secOpenWords = [];
              secTailWords = [];
            } else if (e.type === 'partial') {
              secOpenWords = e.open || [];
              secTailWords = e.tail || [];
            }
          }
        }
        if (!isSecondary && recording) {
          const pv = getLivePreview();
          if (pv) {
            previewEl.textContent = pv;
            previewEl.classList.add('has-text');
          }
        }
      } else if (m.type === 'stopped') {
        if (stopRes) {
          const fn = stopRes;
          stopRes = null;
          fn();
        }
      } else if (m.type === 'error') {
        Object.values(loadResolvers).forEach((r) => r.reject(new Error(m.text)));
        for (const k of Object.keys(loadResolvers)) delete loadResolvers[k];
        if (stopRes) {
          const fn = stopRes;
          stopRes = null;
          fn();
        }
        if (!isSecondary) {
          updateUI('error', { title: 'خطأ في المحرك', preview: m.text, badge: 'Error', autoHideMs: 3500 });
        }
      }
    };
    w.onerror = (err) => reject(err);
  });

  const wasmBuf = chosenWasmBytes.buffer.slice(chosenWasmBytes.byteOffset, chosenWasmBytes.byteOffset + chosenWasmBytes.byteLength);
  const vadBuf = supportVadBytes.buffer.slice(supportVadBytes.byteOffset, supportVadBytes.byteOffset + supportVadBytes.byteLength);
  const paraBuf = supportParaBytes
    ? supportParaBytes.buffer.slice(supportParaBytes.byteOffset, supportParaBytes.byteOffset + supportParaBytes.byteLength)
    : null;

  const transfers = [wasmBuf, vadBuf];
  if (paraBuf) transfers.push(paraBuf);
  w.postMessage({ type: 'init', wasm: wasmBuf, vad: vadBuf, para: paraBuf }, transfers);

  return {
    raw: w,
    readyPromise,
    loadModel(file, bytes) {
      return new Promise((resolve, reject) => {
        loadResolvers[file] = { resolve, reject };
        const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        w.postMessage({ type: 'load-model', file, buf }, [buf]);
      });
    },
    stopSession() {
      return new Promise((resolve) => {
        stopRes = resolve;
        w.postMessage({ type: 'stop' });
        setTimeout(() => {
          if (stopRes) {
            const fn = stopRes;
            stopRes = null;
            fn();
          }
        }, 8000);
      });
    }
  };
}

function shortLangTag(code) {
  if (code === 'ar-EG+en') return 'مصري + EN';
  if (code === 'ar+en') return 'عربي + EN';
  if (code === 'ar-EG') return 'مصري';
  return code;
}

async function ensureModelLoaded(langCode) {
  const res = await window.tinyVoice.ensureLanguageModel(langCode);
  const info = res.lang;
  currentLangCode = info.code;
  isDualMode = Boolean(info.dual);
  activePrimaryLang = info.primaryLang || info.code;
  activePrimaryFile = info.file;
  activeSecondaryLang = info.secondaryLang || 'en';
  activeSecondaryFile = info.secondaryFile || null;

  if (!loadedPrimaryModels.has(activePrimaryFile)) {
    updateUI('downloading', {
      title: `جاري تجهيز موديل ${shortLangTag(currentLangCode)}...`,
      badge: 'Loading',
      progress: isDualMode ? 50 : 100
    });
    await worker.loadModel(activePrimaryFile, res.bytes);
    loadedPrimaryModels.add(activePrimaryFile);
  }

  if (isDualMode && activeSecondaryFile && res.secondaryBytes) {
    if (!secondaryWorker) {
      secondaryWorker = createWorkerInstance(true);
      await secondaryWorker.readyPromise;
    }
    if (!loadedSecondaryModels.has(activeSecondaryFile)) {
      updateUI('downloading', {
        title: 'جاري تجهيز موديل الإنجليزي للدمج...',
        badge: 'EN + AR',
        progress: 90
      });
      await secondaryWorker.loadModel(activeSecondaryFile, res.secondaryBytes);
      loadedSecondaryModels.add(activeSecondaryFile);
    }
  }

  return info;
}

async function bootEngine() {
  try {
    const cfg = await window.tinyVoice.getConfig();
    currentLangCode = cfg.lang || 'ar-EG+en';
    hotkeyLabel = cfg.hotkeyLabel || 'Ctrl + Win';

    updateUI('downloading', {
      title: 'جاري تشغيل TinyASR...',
      badge: hotkeyLabel,
      progress: 10
    });

    const wasmPack = await window.tinyVoice.getWasmBytes();
    chosenWasmBytes = wasmPack.relaxed && WebAssembly.validate(wasmPack.relaxed)
      ? wasmPack.relaxed
      : wasmPack.standard;

    const support = await window.tinyVoice.ensureSupportFiles();
    supportVadBytes = support.vad;
    supportParaBytes = support.para || null;

    worker = createWorkerInstance(false);
    await worker.readyPromise;

    await ensureModelLoaded(currentLangCode);
    engineReady = true;

    updateUI('ready', {
      title: `TinyVoice جاهز (${shortLangTag(currentLangCode)})`,
      badge: hotkeyLabel,
      autoHideMs: 2800
    });
  } catch (err) {
    updateUI('error', {
      title: 'تعذّر تحميل TinyASR',
      preview: String(err.message || err),
      badge: 'Error',
      autoHideMs: 4500
    });
  }
}

async function startRecording() {
  if (!engineReady) {
    updateUI('downloading', { title: 'ثواني، الموديل بيتحمّل...', badge: 'Wait', autoHideMs: 1800 });
    return;
  }
  if (recording) return;

  try {
    await ensureModelLoaded(currentLangCode);
    committedWords = [];
    openWords = [];
    tailWords = [];
    secCommittedWords = [];
    secOpenWords = [];
    secTailWords = [];

    let peak = 0;
    let heard = 0;
    let rawMode = true;
    const recToken = {};

    const onChunk = (samples) => {
      if (!recording || recording.token !== recToken) return;
      let sumSq = 0;
      for (let i = 0; i < samples.length; i++) {
        const v = samples[i];
        sumSq += v * v;
        const av = Math.abs(v);
        if (av > peak) peak = av;
      }
      updateWave(sumSq / samples.length);
      heard += samples.length;

      if (heard >= 2 * 16000 && peak < 0.001 && rawMode) {
        rawMode = false;
        heard = 0;
        const oldStream = recording.stream;
        const oldCtx = recording.ctx;
        try { oldStream.getTracks().forEach((t) => t.stop()); } catch (_) {}
        try { oldCtx.close(); } catch (_) {}
        openMic(false, onChunk)
          .then((m) => {
            if (recording && recording.token === recToken) {
              recording.stream = m.stream;
              recording.ctx = m.ctx;
            } else {
              closeMic(m);
            }
          })
          .catch(() => {});
      }

      if (isDualMode && secondaryWorker) {
        const copyForSec = samples.slice();
        worker.raw.postMessage({ type: 'audio', samples }, [samples.buffer]);
        secondaryWorker.raw.postMessage({ type: 'audio', samples: copyForSec }, [copyForSec.buffer]);
      } else {
        worker.raw.postMessage({ type: 'audio', samples }, [samples.buffer]);
      }
    };

    const mic = await openMic(true, onChunk);
    const startedAt = Date.now();
    timerEl.textContent = '0:00';
    const timerInt = setInterval(() => {
      const sec = Math.floor((Date.now() - startedAt) / 1000);
      timerEl.textContent = formatTimer(sec);
    }, 500);

    recording = { ...mic, timerInt, startedAt, token: recToken };
    worker.raw.postMessage({ type: 'start', file: activePrimaryFile, lang: activePrimaryLang });
    if (isDualMode && secondaryWorker) {
      secondaryWorker.raw.postMessage({ type: 'start', file: activeSecondaryFile, lang: activeSecondaryLang });
    }

    updateUI('recording', {
      title: isDualMode ? 'بيسجّل (مصري + EN)...' : 'بيسجّل...',
      preview: '',
      badge: `${hotkeyLabel} للإيقاف`
    });
  } catch (err) {
    recording = null;
    updateUI('error', {
      title: 'مشكلة في الميكروفون',
      preview: String(err.message || err),
      badge: 'Mic',
      autoHideMs: 3500
    });
  }
}

async function stopRecording() {
  if (!recording) return;
  const rec = recording;
  recording = null;
  closeMic(rec);

  updateUI('processing', {
    title: isDualMode ? 'جاري التحويل والدمج...' : 'جاري التحويل...',
    preview: getLivePreview(),
    badge: 'Working'
  });

  if (isDualMode && secondaryWorker) {
    await Promise.all([worker.stopSession(), secondaryWorker.stopSession()]);
  } else {
    await worker.stopSession();
  }

  const primaryFinal = committedWords.length > 0 ? committedWords : [...openWords, ...tailWords];
  let finalText = '';

  if (isDualMode && secondaryWorker) {
    const secondaryFinal = secCommittedWords.length > 0 ? secCommittedWords : [...secOpenWords, ...secTailWords];
    finalText = await window.tinyVoice.mergeDualWords(primaryFinal, secondaryFinal);
  } else {
    finalText = wordsToText(primaryFinal);
  }

  if (!finalText) {
    updateUI('ready', {
      title: 'مفيش كلام واضح اتسجّل',
      badge: hotkeyLabel,
      autoHideMs: 1800
    });
    return;
  }

  const pasteRes = await window.tinyVoice.submitTranscript(finalText);
  const shortPreview = finalText.length > 62 ? finalText.slice(0, 60) + '…' : finalText;

  updateUI('done', {
    title: pasteRes && pasteRes.pasted ? 'Done • تم اللصق ✓' : 'Done • تم النسخ ✓',
    preview: shortPreview,
    badge: '✓ Done',
    autoHideMs: 2200
  });
}

function cancelRecording() {
  if (!recording) return;
  const rec = recording;
  recording = null;
  closeMic(rec);
  worker.raw.postMessage({ type: 'cancel' });
  if (isDualMode && secondaryWorker) {
    secondaryWorker.raw.postMessage({ type: 'cancel' });
  }
  updateUI('ready', {
    title: 'تم إلغاء التسجيل',
    badge: 'Esc',
    autoHideMs: 1200
  });
}

window.tinyVoice.onDownloadProgress(({ file, received, total }) => {
  const pct = total > 0 ? Math.round((received / total) * 100) : 0;
  const mbGot = (received / 1e6).toFixed(1);
  const mbTot = total > 0 ? (total / 1e6).toFixed(1) : '?';
  const label = file.startsWith('ar')
    ? 'تحميل الموديل المصري'
    : file.startsWith('en')
      ? 'تحميل الموديل الإنجليزي'
      : `تحميل ${file}`;
  updateUI('downloading', {
    title: `${label}... ${pct}%`,
    preview: `${mbGot} / ${mbTot} MB`,
    badge: `${pct}%`,
    progress: pct
  });
});

window.tinyVoice.onCommand(async (cmd) => {
  if (cmd.type === 'toggle') {
    if (recording) await stopRecording();
    else await startRecording();
  } else if (cmd.type === 'start') {
    await startRecording();
  } else if (cmd.type === 'stop') {
    await stopRecording();
  } else if (cmd.type === 'cancel') {
    cancelRecording();
  } else if (cmd.type === 'hotkey-label') {
    hotkeyLabel = cmd.label;
  } else if (cmd.type === 'set-lang') {
    if (recording) cancelRecording();
    try {
      await ensureModelLoaded(cmd.lang);
      updateUI('ready', {
        title: `اللغة: ${shortLangTag(cmd.lang)}`,
        badge: hotkeyLabel,
        autoHideMs: 2200
      });
    } catch (err) {
      updateUI('error', {
        title: 'فشل تحميل الموديل',
        preview: String(err.message || err),
        badge: 'Error',
        autoHideMs: 3500
      });
    }
  }
});

bootEngine();
