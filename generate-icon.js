/**
 * 生成托盘图标 PNG 文件
 * 运行: node generate-icon.js
 * 生成: assets/tray-icon.png (32x32)
 */
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

function crc32(buf) {
  let crc = 0xFFFFFFFF;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c;
  }
  for (let i = 0; i < buf.length; i++) {
    crc = table[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function createChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lengthBuf = Buffer.alloc(4);
  lengthBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lengthBuf, typeBuf, data, crcBuf]);
}

function createPNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // color type RGBA
  ihdr[10] = 0;  // compression
  ihdr[11] = 0;  // filter
  ihdr[12] = 0;  // interlace

  // Each row starts with filter byte 0
  const stride = width * 4;
  const rawData = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    rawData[rowStart] = 0; // filter byte
    rgba.copy(rawData, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(rawData, { level: 9 });

  return Buffer.concat([
    signature,
    createChunk('IHDR', ihdr),
    createChunk('IDAT', compressed),
    createChunk('IEND', Buffer.alloc(0))
  ]);
}

// Generate a 32x32 icon: dark circle with gold ¥ symbol
const size = 32;
const rgba = Buffer.alloc(size * size * 4);
const center = size / 2;
const outerRadius = size / 2 - 1;
const innerRadius = outerRadius - 2;

for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const dx = x - center + 0.5;
    const dy = y - center + 0.5;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const idx = (y * size + x) * 4;

    if (dist <= outerRadius) {
      let r, g, b, a = 255;

      if (dist > innerRadius) {
        // Border ring - dark
        r = 30; g = 30; b = 38;
      } else {
        // Inner area - dark with subtle gradient
        const t = dist / innerRadius;
        r = Math.round(36 + t * 10);
        g = Math.round(36 + t * 10);
        b = Math.round(48 + t * 10);

        // Draw ¥ symbol (simplified pixel art)
        const rx = Math.abs(dx);
        const ry = Math.abs(dy);

        // Top V of ¥
        if (ry > 2 && ry < 7 && rx > 0.5 && rx < ry * 0.8 + 1.5 && ry < 7) {
          // Two diagonal lines forming V
          if (Math.abs(rx - ry * 0.7) < 1.2 || Math.abs(rx + ry * 0.7 - 0) < 1.2) {
            r = 251; g = 191; b = 36; // gold
          }
        }

        // Vertical stem
        if (rx < 1.2 && ry >= 5 && ry < 11) {
          r = 251; g = 191; b = 36;
        }

        // Two horizontal bars
        if (Math.abs(ry - 7) < 0.8 && rx < 4) {
          r = 251; g = 191; b = 36;
        }
        if (Math.abs(ry - 9) < 0.8 && rx < 4.5) {
          r = 251; g = 191; b = 36;
        }

        // Bottom hook of ¥
        if (ry >= 10 && ry < 13 && rx < 2.5) {
          r = 251; g = 191; b = 36;
        }
      }

      // Anti-alias edge
      if (dist > outerRadius - 1) {
        a = Math.round(Math.max(0, Math.min(1, outerRadius + 0.5 - dist)) * 255);
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = a;
    } else if (dist <= outerRadius + 1) {
      // Anti-alias edge
      const alpha = Math.max(0, Math.min(1, outerRadius + 0.5 - dist));
      rgba[idx] = 30;
      rgba[idx + 1] = 30;
      rgba[idx + 2] = 38;
      rgba[idx + 3] = Math.round(alpha * 255);
    } else {
      rgba[idx + 3] = 0;
    }
  }
}

const png = createPNG(size, size, rgba);
const outDir = path.join(__dirname, 'assets');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}
const outPath = path.join(outDir, 'tray-icon.png');
fs.writeFileSync(outPath, png);
console.log('Icon generated:', outPath, `(${png.length} bytes)`);
