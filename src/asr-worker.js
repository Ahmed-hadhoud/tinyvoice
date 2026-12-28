// TinyASR WebAssembly Recognition Worker
// Based on the official dkaraush/tinyasr WASM C-API (GPL-3.0)

let MEM = null;
let x = null;
const models = {}; // file -> tinyasr_models pointer
const BEAM = 1;
let S = 0;
let M = 0;
let vad = null;
let para = null;

const mem = () => new Uint8Array(MEM.buffer);

function readCStr(ptr) {
  if (!ptr) return null;
  const m = mem();
  let end = ptr;
  while (m[end]) end++;
  return new TextDecoder().decode(m.slice(ptr, end));
}

function putBytes(bytes) {
  const ptr = x.tinyasr_alloc(bytes.length);
  mem().set(bytes, ptr);
  return [ptr, bytes.length];
}

function putCStr(str) {
  return putBytes(new TextEncoder().encode(str + '\0'));
}

function freeBytes([ptr, len]) {
  x.tinyasr_dealloc(ptr, len);
}

function withPcm(samples, fn) {
  const byteLen = samples.length * 4;
  const ptr = x.tinyasr_alloc(byteLen);
  new Float32Array(MEM.buffer, ptr, samples.length).set(samples);
  try {
    return fn(ptr);
  } finally {
    x.tinyasr_dealloc(ptr, byteLen);
  }
}

function loadModel(file, buf) {
  if (models[file]) return;
  const a = putBytes(new Uint8Array(buf));
  const v = putBytes(vad);
  const errPtr = x.tinyasr_alloc(256);
  const handle = x.tinyasr_load(a[0], a[1], v[0], v[1], errPtr, 256);
  freeBytes(a);
  freeBytes(v);
  const errMsg = readCStr(errPtr);
  x.tinyasr_dealloc(errPtr, 256);
  if (!handle) {
    throw new Error(errMsg || 'Could not load model ' + file);
  }
  if (para && para.length > 0) {
    const pb = putBytes(para);
    const pe = x.tinyasr_alloc(256);
    x.tinyasr_set_para(handle, pb[0], pb[1], pe, 256);
    freeBytes(pb);
    x.tinyasr_dealloc(pe, 256);
  }
  models[file] = handle;
}

function newSession(lang) {
  const l = putCStr(lang || '');
  const errPtr = x.tinyasr_alloc(512);
  mem()[errPtr] = 0;
  const handle = x.tinyasr_session_new(M, l[0], x.tinyasr_clock(), BEAM, 0, errPtr, 512);
  const errMsg = readCStr(errPtr);
  freeBytes(l);
  x.tinyasr_dealloc(errPtr, 512);
  if (!handle) {
    throw new Error(errMsg || 'Could not start TinyASR session for ' + lang);
  }
  return handle;
}

function finishSession(emitEvents = true) {
  if (!S) return;
  const rawJson = readCStr(x.tinyasr_session_finish(S));
  x.tinyasr_session_free(S);
  S = 0;
  if (emitEvents && rawJson) {
    postMessage({ type: 'events', ev: JSON.parse(rawJson) });
  }
}

onmessage = (ev) => {
  const m = ev.data;
  try {
    if (m.type === 'init') {
      vad = new Uint8Array(m.vad);
      para = m.para ? new Uint8Array(m.para) : null;
      const now = () => performance.now() / 1000;
      const mod = new WebAssembly.Module(m.wasm);
      x = new WebAssembly.Instance(mod, { env: { now } }).exports;
      MEM = x.memory;
      postMessage({ type: 'ready' });
    } else if (m.type === 'load-model') {
      const t0 = performance.now();
      loadModel(m.file, m.buf);
      postMessage({ type: 'model-loaded', file: m.file, ms: Math.round(performance.now() - t0) });
    } else if (m.type === 'start') {
      finishSession(false);
      M = models[m.file];
      if (!M) throw new Error('Model not loaded: ' + m.file);
      S = newSession(m.lang);
      postMessage({ type: 'started', lang: m.lang });
    } else if (m.type === 'audio') {
      if (S) {
        const rawJson = readCStr(withPcm(m.samples, (ptr) => x.tinyasr_session_push(S, ptr, m.samples.length)));
        if (rawJson) {
          postMessage({ type: 'events', ev: JSON.parse(rawJson) });
        }
      }
    } else if (m.type === 'stop') {
      finishSession(true);
      postMessage({ type: 'stopped' });
    } else if (m.type === 'cancel') {
      if (S) {
        x.tinyasr_session_free(S);
        S = 0;
      }
      postMessage({ type: 'canceled' });
    }
  } catch (err) {
    postMessage({ type: 'error', text: String((err && err.message) || err) });
  }
};
