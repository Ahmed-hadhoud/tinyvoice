const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const https = require('https');
const http = require('http');

const MIRRORS = [
  'https://raw.githubusercontent.com/dkaraush/tinyasr/main/models/',
  'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/'
];

const LANGUAGES = [
  {
    code: 'ar-EG+en',
    label: 'العربية (مصري) + English [مختلط]',
    file: 'ar.tzf',
    primaryLang: 'ar-EG',
    secondaryFile: 'en-ru-uk.tzf',
    secondaryLang: 'en',
    dual: true,
    mb: 64.7,
    rtl: true
  },
  {
    code: 'ar+en',
    label: 'العربية (فصحى) + English [مختلط]',
    file: 'ar.tzf',
    primaryLang: 'ar',
    secondaryFile: 'en-ru-uk.tzf',
    secondaryLang: 'en',
    dual: true,
    mb: 64.7,
    rtl: true
  },
  { code: 'ar-EG', label: 'العربية (مصري فقط) — Egyptian Arabic', file: 'ar.tzf', mb: 31.3, rtl: true },
  { code: 'ar', label: 'العربية (فصحى) — Standard Arabic', file: 'ar.tzf', mb: 31.3, rtl: true },
  { code: 'ar-Gulf', label: 'العربية (خليجي) — Gulf Arabic', file: 'ar.tzf', mb: 31.3, rtl: true },
  { code: 'ar-Levantine', label: 'العربية (شامي) — Levantine Arabic', file: 'ar.tzf', mb: 31.3, rtl: true },
  { code: 'ar-IQ', label: 'العربية (عراقي) — Iraqi Arabic', file: 'ar.tzf', mb: 31.3, rtl: true },
  { code: 'ar-MA', label: 'العربية (مغربي) — Moroccan Arabic', file: 'ar.tzf', mb: 31.3, rtl: true },
  { code: 'ar-SD', label: 'العربية (سوداني) — Sudanese Arabic', file: 'ar.tzf', mb: 31.3, rtl: true },
  { code: 'en', label: 'English', file: 'en-ru-uk.tzf', mb: 33.4, rtl: false },
  { code: 'fr', label: 'Français (French)', file: 'fr-de.tzf', mb: 32.3, rtl: false },
  { code: 'de', label: 'Deutsch (German)', file: 'fr-de.tzf', mb: 32.3, rtl: false },
  { code: 'es', label: 'Español (Spanish)', file: 'en-es-it-pt.tzf', mb: 32.2, rtl: false },
  { code: 'tr', label: 'Türkçe (Turkish)', file: 'tr-az.tzf', mb: 31.3, rtl: false }
];

const SUPPORT_FILES = [
  { file: 'silero_vad.onnx', mb: 1.9, required: true },
  { file: 'tinypar.tpar', mb: 0.7, required: false }
];

function getLanguageInfo(code) {
  return LANGUAGES.find(l => l.code === code) || LANGUAGES[0];
}

function downloadUrlToFile(url, destPath, onProgress, redirectsLeft = 6) {
  return new Promise((resolve, reject) => {
    if (redirectsLeft <= 0) return reject(new Error('Too many redirects'));
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(url, { headers: { 'User-Agent': 'TinyVoice/1.0' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        const nextUrl = new URL(res.headers.location, url).toString();
        res.resume();
        return downloadUrlToFile(nextUrl, destPath, onProgress, redirectsLeft - 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
      }
      const total = parseInt(res.headers['content-length'] || '0', 10);
      let received = 0;
      const tmpPath = destPath + '.tmp';
      const out = fs.createWriteStream(tmpPath);

      res.on('data', (chunk) => {
        received += chunk.length;
        if (onProgress) onProgress(received, total);
      });

      res.pipe(out);

      out.on('finish', () => {
        out.close(() => {
          try {
            if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
            fs.renameSync(tmpPath, destPath);
            resolve(destPath);
          } catch (err) {
            reject(err);
          }
        });
      });

      const fail = (err) => {
        out.destroy();
        try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) {}
        reject(err);
      };
      res.on('error', fail);
      out.on('error', fail);
    });
    req.on('error', reject);
    req.setTimeout(30000, () => {
      req.destroy(new Error('Download timed out'));
    });
  });
}

async function ensureModelFile(modelsDir, fileName, onProgress) {
  fs.mkdirSync(modelsDir, { recursive: true });
  const gzName = fileName.endsWith('.gz') ? fileName : fileName + '.gz';
  const localGzPath = path.join(modelsDir, gzName);
  const localPlainPath = path.join(modelsDir, fileName.replace(/\.gz$/, ''));

  if (fs.existsSync(localPlainPath) && fs.statSync(localPlainPath).size > 1000) {
    return fs.readFileSync(localPlainPath);
  }

  if (!fs.existsSync(localGzPath) || fs.statSync(localGzPath).size < 1000) {
    let lastErr = null;
    for (const mirror of MIRRORS) {
      try {
        await downloadUrlToFile(mirror + gzName, localGzPath, onProgress);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (lastErr) throw lastErr;
  }

  const raw = fs.readFileSync(localGzPath);
  if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
    return zlib.gunzipSync(raw);
  }
  return raw;
}

module.exports = {
  LANGUAGES,
  SUPPORT_FILES,
  getLanguageInfo,
  ensureModelFile
};
