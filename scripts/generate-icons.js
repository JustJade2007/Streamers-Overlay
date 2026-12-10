'use strict';

/**
 * Pure Node generator for assets/icon.png (256x256) and assets/icon.ico (multi-size Windows ICO).
 * Uses Node's built-in zlib without native image dependencies.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ASSETS_DIR = path.join(__dirname, '..', 'assets');

// CRC32 table for PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, combined, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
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
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const outX = Math.max(qx, 0);
  const outY = Math.max(qy, 0);
  return Math.hypot(outX, outY) + Math.min(Math.max(qx, qy), 0) - r;
}

function blendPixel(rgba, idx, r, g, b, a) {
  if (a <= 0) return;
  const alpha = Math.min(1, Math.max(0, a));
  const inv = 1 - alpha;
  rgba[idx] = Math.round(r * alpha + rgba[idx] * inv);
  rgba[idx + 1] = Math.round(g * alpha + rgba[idx + 1] * inv);
  rgba[idx + 2] = Math.round(b * alpha + rgba[idx + 2] * inv);
  rgba[idx + 3] = Math.round(Math.min(255, rgba[idx + 3] + alpha * (255 - rgba[idx + 3])));
}

function renderIconRgba(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const half = size / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const nx = (x + 0.5 - half) / half; // -1..1
      const ny = (y + 0.5 - half) / half; // -1..1

      // Rounded square background badge
      const dBg = sdRoundedBox(nx, ny, 0.88, 0.88, 0.28);
      if (dBg < 0.03) {
        const aa = Math.min(1, Math.max(0, (0.02 - dBg) / 0.04));
        const t = (nx + ny + 2) / 4;
        const r = Math.round(22 + 34 * t);
        const g = Math.round(18 + 22 * t);
        const b = Math.round(48 + 70 * (1 - t));
        blendPixel(rgba, idx, r, g, b, aa);

        // Subtle inner rim highlight
        if (dBg > -0.05) {
          blendPixel(rgba, idx, 139, 92, 246, aa * 0.45);
        }
      }

      // Speech bubble body
      const dBubble = sdRoundedBox(nx, ny + 0.04, 0.52, 0.38, 0.16);
      // Speech bubble tail triangle (bottom-left)
      const tx = nx + 0.24;
      const ty = ny - 0.38;
      const inTail = tx >= -0.10 && tx <= 0.14 && ty >= -0.06 && ty <= 0.18 && (ty <= -tx * 0.9 + 0.12);

      if (dBubble < 0.025 || inTail) {
        const aa = inTail ? 1 : Math.min(1, Math.max(0, (0.02 - dBubble) / 0.035));
        const gT = (nx + 0.55) / 1.1;
        const cr = Math.round(124 + 52 * gT);
        const cg = Math.round(92 + 128 * gT);
        const cb = Math.round(255 - 15 * gT);
        blendPixel(rgba, idx, cr, cg, cb, aa);
      }

      // Three crisp chat indicator dots inside bubble
      const dotPositions = [-0.24, 0, 0.24];
      for (const dx of dotPositions) {
        const dist = Math.hypot(nx - dx, ny + 0.04);
        if (dist < 0.085) {
          const aa = Math.min(1, Math.max(0, (0.08 - dist) / 0.025));
          blendPixel(rgba, idx, 255, 255, 255, aa * 0.96);
        }
      }
    }
  }
  return rgba;
}

function buildIco(entries) {
  // ICO header: 6 bytes
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;

  for (const entry of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = entry.size >= 256 ? 0 : entry.size;
    dir[1] = entry.size >= 256 ? 0 : entry.size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4); // color planes
    dir.writeUInt16LE(32, 6); // bits per pixel
    dir.writeUInt32LE(entry.png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += entry.png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)]);
}

function main() {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  const png256 = encodePng(256, 256, renderIconRgba(256));
  fs.writeFileSync(path.join(ASSETS_DIR, 'icon.png'), png256);

  const sizes = [16, 32, 48, 64, 128, 256];
  const icoEntries = sizes.map((size) => ({
    size,
    png: size === 256 ? png256 : encodePng(size, size, renderIconRgba(size))
  }));

  fs.writeFileSync(path.join(ASSETS_DIR, 'icon.ico'), buildIco(icoEntries));
  console.log('Generated assets/icon.png and assets/icon.ico');
}

main();
