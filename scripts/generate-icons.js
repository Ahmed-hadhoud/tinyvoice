// Pure Node.js PNG + ICO generator for TinyVoice app & tray icons (zero external dependencies)
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function drawIcon(size, accentTop, accentBot) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const r = size * 0.46;

  function blend(x, y, cr, cg, cb, ca) {
    if (x < 0 || y < 0 || x >= size || y >= size || ca <= 0) return;
    const idx = (y * size + x) * 4;
    const a = ca / 255;
    const inv = 1 - a;
    const bgA = buf[idx + 3] / 255;
    const outA = a + bgA * inv;
    if (outA <= 0) return;
    buf[idx] = Math.round((cr * a + buf[idx] * bgA * inv) / outA);
    buf[idx + 1] = Math.round((cg * a + buf[idx + 1] * bgA * inv) / outA);
    buf[idx + 2] = Math.round((cb * a + buf[idx + 2] * bgA * inv) / outA);
    buf[idx + 3] = Math.round(outA * 255);
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);

      // Rounded squircle/circle background with smooth anti-aliasing
      const edge = r - dist;
      if (edge > -1) {
        const alpha = Math.max(0, Math.min(1, edge + 0.5));
        const t = (x / size * 0.4 + y / size * 0.6);
        const cr = Math.round(accentTop[0] + (accentBot[0] - accentTop[0]) * t);
        const cg = Math.round(accentTop[1] + (accentBot[1] - accentTop[1]) * t);
        const cb = Math.round(accentTop[2] + (accentBot[2] - accentTop[2]) * t);
        blend(x, y, cr, cg, cb, Math.round(alpha * 255));
      }

      // Draw modern 5-bar waveform / mic glyph in crisp white
      const nx = dx / size;
      const ny = dy / size;
      const bars = [
        { bx: -0.22, bh: 0.10, bw: 0.042 },
        { bx: -0.11, bh: 0.20, bw: 0.042 },
        { bx: 0.0, bh: 0.27, bw: 0.046 },
        { bx: 0.11, bh: 0.18, bw: 0.042 },
        { bx: 0.22, bh: 0.09, bw: 0.042 }
      ];
      for (const b of bars) {
        const capY = Math.max(0, Math.abs(ny) - (b.bh - b.bw));
        const bDist = Math.hypot(nx - b.bx, capY);
        const bEdge = (b.bw - bDist) * size;
        if (bEdge > -1) {
          const a = Math.max(0, Math.min(1, bEdge + 0.5));
          blend(x, y, 255, 255, 255, Math.round(a * 255));
        }
      }
    }
  }
  return encodePNG(size, size, buf);
}

function makeIco(pngBuffers, sizes) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(pngBuffers.length, 4);

  const dirEntries = [];
  let offset = 6 + 16 * pngBuffers.length;
  for (let i = 0; i < pngBuffers.length; i++) {
    const entry = Buffer.alloc(16);
    const s = sizes[i];
    entry[0] = s >= 256 ? 0 : s;
    entry[1] = s >= 256 ? 0 : s;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(pngBuffers[i].length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += pngBuffers[i].length;
  }
  return Buffer.concat([header, ...dirEntries, ...pngBuffers]);
}

const outDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(outDir, { recursive: true });

// Main app icon (deep indigo -> electric cyan) — 512x512 required for macOS .icns
const app512 = drawIcon(512, [37, 99, 235], [14, 165, 233]);
const app256 = drawIcon(256, [37, 99, 235], [14, 165, 233]);
const app64 = drawIcon(64, [37, 99, 235], [14, 165, 233]);
const app32 = drawIcon(32, [37, 99, 235], [14, 165, 233]);
const app16 = drawIcon(16, [37, 99, 235], [14, 165, 233]);

fs.writeFileSync(path.join(outDir, 'icon.png'), app512);
fs.writeFileSync(path.join(outDir, 'icon.ico'), makeIco([app16, app32, app64, app256], [16, 32, 64, 256]));

// Status tray icons (32x32 crisp for HiDPI)
fs.writeFileSync(path.join(outDir, 'tray-idle.png'), drawIcon(32, [37, 99, 235], [14, 165, 233]));
fs.writeFileSync(path.join(outDir, 'tray-recording.png'), drawIcon(32, [239, 68, 68], [220, 38, 38]));
fs.writeFileSync(path.join(outDir, 'tray-processing.png'), drawIcon(32, [245, 158, 11], [217, 119, 6]));
fs.writeFileSync(path.join(outDir, 'tray-done.png'), drawIcon(32, [16, 185, 129], [5, 150, 105]));

console.log('Generated all TinyVoice icons in assets/');
