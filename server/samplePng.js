import zlib from 'node:zlib';

/**
 * Pure-Node minimal PNG encoder (no native binary deps).
 * Generates a crisp 400x200 dark chart-style card for POST /api/whatsapp/test.
 */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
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

export function generateTestPngBuffer() {
  const width = 400;
  const height = 200;
  const raw = Buffer.alloc(height * (1 + width * 4));

  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 4;
      // Dark obsidian background
      let r = 11;
      let g = 15;
      let b = 22;

      // Subtle grid lines
      if (x % 40 === 0 || y % 40 === 0) {
        r = 22;
        g = 30;
        b = 44;
      }

      // Mock profit zone (green tint)
      if (x >= 120 && x <= 340 && y >= 36 && y <= 108) {
        r = 16;
        g = 62;
        b = 48;
      }
      // Mock risk zone (red tint)
      if (x >= 120 && x <= 340 && y >= 109 && y <= 156) {
        r = 68;
        g = 22;
        b = 30;
      }
      // Border frame
      if (x < 3 || x >= width - 3 || y < 3 || y >= height - 3) {
        r = 16;
        g = 185;
        b = 129;
      }
      // Entry horizontal line
      if (x >= 40 && x <= 360 && y >= 107 && y <= 110) {
        r = 56;
        g = 189;
        b = 248;
      }
      // TP2 line
      if (x >= 40 && x <= 360 && y >= 35 && y <= 37) {
        r = 52;
        g = 211;
        b = 153;
      }
      // SL line
      if (x >= 40 && x <= 360 && y >= 155 && y <= 157) {
        r = 248;
        g = 113;
        b = 113;
      }

      // Simple ascending mock candle bars
      const bars = [
        { cx: 70, top: 132, bot: 162, up: false },
        { cx: 95, top: 120, bot: 148, up: true },
        { cx: 120, top: 102, bot: 134, up: true },
        { cx: 155, top: 88, bot: 118, up: true },
        { cx: 190, top: 72, bot: 100, up: true },
        { cx: 225, top: 78, bot: 96, up: false },
        { cx: 260, top: 56, bot: 86, up: true },
        { cx: 295, top: 44, bot: 68, up: true },
      ];
      for (const bar of bars) {
        if (Math.abs(x - bar.cx) <= 5 && y >= bar.top && y <= bar.bot) {
          r = bar.up ? 16 : 244;
          g = bar.up ? 185 : 63;
          b = bar.up ? 129 : 94;
        } else if (x === bar.cx && y >= bar.top - 10 && y <= bar.bot + 8) {
          r = bar.up ? 52 : 251;
          g = bar.up ? 211 : 113;
          b = bar.up ? 153 : 133;
        }
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
