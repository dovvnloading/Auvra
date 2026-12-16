// Image reading and writing for the character kit builder: PNG in and out, baseline JPEG out,
// box downscaling and filling the texels no surface uses. Node only; no packages.
import zlib from 'node:zlib';

/** @typedef {{ width: number, height: number, channels: number, data: Uint8Array }} Picture */

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const PNG_CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Undoes the PNG row filters of a width x height image whose bytes start at `offset`. */
const unfilterRows = (raw, offset, stride, height, step) => {
  const rows = new Uint8Array(stride * height);
  let above = new Uint8Array(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[offset + y * (stride + 1)];
    const line = raw.subarray(offset + y * (stride + 1) + 1, offset + (y + 1) * (stride + 1));
    const row = rows.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x += 1) {
      const left = x >= step ? row[x - step] : 0;
      const up = above[x];
      const corner = x >= step ? above[x - step] : 0;
      let value = line[x];
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) {
        const guess = left + up - corner;
        const toLeft = Math.abs(guess - left);
        const toUp = Math.abs(guess - up);
        const toCorner = Math.abs(guess - corner);
        value += toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner;
      } else if (filter !== 0) throw new Error(`Unknown PNG row filter ${filter}`);
      row[x] = value & 255;
    }
    above = row;
  }
  return rows;
};

// Interlaced files store seven smaller images: first column and row, then the step between pixels.
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

/** Unpacks a PNG (any colour type, 1 to 16 bits, interlaced or not) to 8-bit RGBA. */
export const decodePng = (bytes) => {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!file.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('Not a PNG file');
  let width = 0;
  let height = 0;
  let depth = 0;
  let colorType = 0;
  let interlaced = false;
  let palette = null;
  let transparency = null;
  const compressed = [];
  for (let at = 8; at + 8 <= file.length;) {
    const length = file.readUInt32BE(at);
    const type = file.toString('latin1', at + 4, at + 8);
    const body = file.subarray(at + 8, at + 8 + length);
    at += 12 + length;
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      depth = body[8];
      colorType = body[9];
      interlaced = body[12] === 1;
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') transparency = body;
    else if (type === 'IDAT') compressed.push(body);
    else if (type === 'IEND') break;
  }
  const channels = PNG_CHANNELS[colorType];
  if (!channels || ![1, 2, 4, 8, 16].includes(depth)) throw new Error(`PNG colour type ${colorType} at ${depth} bits is not read`);
  const bitsPerPixel = channels * depth;
  const step = Math.max(1, bitsPerPixel >> 3);
  const raw = zlib.inflateSync(Buffer.concat(compressed));
  const maximum = (1 << depth) - 1;
  // A grey or RGB file may name one colour, at the file's own depth, as fully see-through.
  const clear = transparency && (colorType === 0 || colorType === 2)
    ? Array.from({ length: colorType === 0 ? 1 : 3 }, (_, at) => transparency.readUInt16BE(at * 2))
    : null;
  const data = new Uint8Array(width * height * 4);
  const passes = interlaced ? ADAM7 : [[0, 0, 1, 1]];
  let offset = 0;
  for (const [left, top, stepX, stepY] of passes) {
    const passWidth = Math.ceil((width - left) / stepX);
    const passHeight = Math.ceil((height - top) / stepY);
    if (passWidth <= 0 || passHeight <= 0) continue;
    const stride = Math.ceil((passWidth * bitsPerPixel) / 8);
    const rows = unfilterRows(raw, offset, stride, passHeight, step);
    offset += (stride + 1) * passHeight;
    const sample = (y, index) => {
      // The index-th sample of row y at the file's own depth.
      const row = y * stride;
      if (depth === 8) return rows[row + index];
      if (depth === 16) return (rows[row + index * 2] << 8) | rows[row + index * 2 + 1];
      const perByte = 8 / depth;
      const byte = rows[row + Math.floor(index / perByte)];
      return (byte >> (8 - depth * ((index % perByte) + 1))) & maximum;
    };
    const eight = (value) => (depth === 8 ? value : depth === 16 ? value >> 8 : Math.round((value * 255) / maximum));
    for (let py = 0; py < passHeight; py += 1) {
      for (let px = 0; px < passWidth; px += 1) {
        const out = ((top + py * stepY) * width + left + px * stepX) * 4;
        if (colorType === 3) {
          const entry = sample(py, px);
          data[out] = palette[entry * 3];
          data[out + 1] = palette[entry * 3 + 1];
          data[out + 2] = palette[entry * 3 + 2];
          data[out + 3] = transparency && entry < transparency.length ? transparency[entry] : 255;
          continue;
        }
        const first = px * channels;
        const red = sample(py, first);
        const green = channels <= 2 ? red : sample(py, first + 1);
        const blue = channels <= 2 ? red : sample(py, first + 2);
        data[out] = eight(red);
        data[out + 1] = eight(green);
        data[out + 2] = eight(blue);
        if (channels === 2 || channels === 4) data[out + 3] = eight(sample(py, first + channels - 1));
        else if (clear && red === clear[0] && (channels === 1 || (green === clear[1] && blue === clear[2]))) data[out + 3] = 0;
        else data[out + 3] = 255;
      }
    }
  }
  return { width, height, channels: 4, data };
};

const pngChunk = (type, body) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), body])) >>> 0, 0);
  return Buffer.concat([head, body, crc]);
};

/** Packs a picture of 1 (grey), 2 (grey and alpha), 3 (RGB) or 4 (RGBA) channels as a PNG. */
export const encodePng = ({ width, height, channels, data }) => {
  const colorType = { 1: 0, 2: 4, 3: 2, 4: 6 }[channels];
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  const candidate = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const row = data.subarray(y * stride, (y + 1) * stride);
    const above = y > 0 ? data.subarray((y - 1) * stride, y * stride) : null;
    let bestFilter = 0;
    let bestCost = Infinity;
    for (let filter = 0; filter < 5; filter += 1) {
      let cost = 0;
      for (let x = 0; x < stride; x += 1) {
        const left = x >= channels ? row[x - channels] : 0;
        const up = above ? above[x] : 0;
        const corner = above && x >= channels ? above[x - channels] : 0;
        let predicted = 0;
        if (filter === 1) predicted = left;
        else if (filter === 2) predicted = up;
        else if (filter === 3) predicted = (left + up) >> 1;
        else if (filter === 4) {
          const guess = left + up - corner;
          const toLeft = Math.abs(guess - left);
          const toUp = Math.abs(guess - up);
          const toCorner = Math.abs(guess - corner);
          predicted = toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner;
        }
        const value = (row[x] - predicted) & 255;
        cost += value < 128 ? value : 256 - value;
      }
      if (cost < bestCost) {
        bestCost = cost;
        bestFilter = filter;
      }
    }
    const out = raw.subarray(y * (stride + 1), (y + 1) * (stride + 1));
    out[0] = bestFilter;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? row[x - channels] : 0;
      const up = above ? above[x] : 0;
      const corner = above && x >= channels ? above[x - channels] : 0;
      let predicted = 0;
      if (bestFilter === 1) predicted = left;
      else if (bestFilter === 2) predicted = up;
      else if (bestFilter === 3) predicted = (left + up) >> 1;
      else if (bestFilter === 4) {
        const guess = left + up - corner;
        const toLeft = Math.abs(guess - left);
        const toUp = Math.abs(guess - up);
        const toCorner = Math.abs(guess - corner);
        predicted = toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner;
      }
      candidate[x] = (row[x] - predicted) & 255;
    }
    candidate.copy(out, 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = colorType;
  return new Uint8Array(Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]));
};

// ---- Baseline JPEG (ITU T.81), 4:2:0 colour or one grey channel ----

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];
const LUMA_QUANT = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];
const CHROMA_QUANT = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
  ...new Array(32).fill(99),
];
const DC_LUMA = { counts: [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], symbols: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
const DC_CHROMA = { counts: [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], symbols: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
const AC_LUMA = {
  counts: [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d],
  symbols: [
    0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
    0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
    0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
    0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
    0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
    0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
    0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
    0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
    0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
    0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
    0xf9, 0xfa,
  ],
};
const AC_CHROMA = {
  counts: [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77],
  symbols: [
    0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
    0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
    0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
    0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
    0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
    0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
    0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
    0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
    0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
    0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
    0xf9, 0xfa,
  ],
};

/** Code and length for each symbol of a table given as counts per code length (T.81 Annex C). */
const huffmanCodes = ({ counts, symbols }) => {
  const codes = new Map();
  let code = 0;
  let next = 0;
  for (let length = 1; length <= 16; length += 1) {
    for (let index = 0; index < counts[length - 1]; index += 1) {
      codes.set(symbols[next], { code, length });
      next += 1;
      code += 1;
    }
    code <<= 1;
  }
  return codes;
};

const scaledQuant = (table, quality) => {
  const clamped = Math.min(100, Math.max(1, quality));
  const scale = clamped < 50 ? 5000 / clamped : 200 - clamped * 2;
  return table.map((value) => Math.min(255, Math.max(1, Math.floor((value * scale + 50) / 100))));
};

// cos table: COS[u * 8 + x] = C(u) / 2 * cos((2x + 1) u pi / 16)
const COS = new Float64Array(64);
for (let u = 0; u < 8; u += 1) {
  for (let x = 0; x < 8; x += 1) COS[u * 8 + x] = (u === 0 ? Math.SQRT1_2 : 1) * 0.5 * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
}

class BitWriter {
  constructor() {
    this.bytes = [];
    this.buffer = 0;
    this.count = 0;
  }

  write(code, length) {
    for (let bit = length - 1; bit >= 0; bit -= 1) {
      this.buffer = (this.buffer << 1) | ((code >> bit) & 1);
      this.count += 1;
      if (this.count === 8) {
        this.bytes.push(this.buffer);
        if (this.buffer === 0xff) this.bytes.push(0);
        this.buffer = 0;
        this.count = 0;
      }
    }
  }

  flush() {
    if (this.count > 0) this.write((1 << (8 - this.count)) - 1, 8 - this.count);
  }
}

const bitLength = (value) => {
  let magnitude = Math.abs(value);
  let length = 0;
  while (magnitude) {
    length += 1;
    magnitude >>= 1;
  }
  return length;
};

/** DCT, quantisation and Huffman coding of one 8x8 block; returns the block's DC value. */
const encodeBlock = (block, quant, previousDc, dcCodes, acCodes, writer) => {
  const rowPass = new Float64Array(64);
  for (let y = 0; y < 8; y += 1) {
    for (let u = 0; u < 8; u += 1) {
      let sum = 0;
      for (let x = 0; x < 8; x += 1) sum += COS[u * 8 + x] * block[y * 8 + x];
      rowPass[y * 8 + u] = sum;
    }
  }
  const coefficients = new Int32Array(64);
  for (let u = 0; u < 8; u += 1) {
    for (let v = 0; v < 8; v += 1) {
      let sum = 0;
      for (let y = 0; y < 8; y += 1) sum += COS[v * 8 + y] * rowPass[y * 8 + u];
      coefficients[v * 8 + u] = Math.round(sum / quant[v * 8 + u]);
    }
  }
  const dc = coefficients[0];
  const difference = dc - previousDc;
  const dcSize = bitLength(difference);
  const dcCode = dcCodes.get(dcSize);
  writer.write(dcCode.code, dcCode.length);
  if (dcSize) writer.write(difference < 0 ? difference + (1 << dcSize) - 1 : difference, dcSize);
  let run = 0;
  for (let index = 1; index < 64; index += 1) {
    const value = coefficients[ZIGZAG[index]];
    if (value === 0) {
      run += 1;
      continue;
    }
    while (run > 15) {
      const zeros = acCodes.get(0xf0);
      writer.write(zeros.code, zeros.length);
      run -= 16;
    }
    const size = bitLength(value);
    const code = acCodes.get((run << 4) | size);
    writer.write(code.code, code.length);
    writer.write(value < 0 ? value + (1 << size) - 1 : value, size);
    run = 0;
  }
  if (run > 0) {
    const end = acCodes.get(0x00);
    writer.write(end.code, end.length);
  }
  return dc;
};

const segment = (marker, body) => {
  const head = Buffer.alloc(4);
  head.writeUInt16BE(marker, 0);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, Buffer.from(body)]);
};

const huffmanSegmentBody = (tables) => {
  const parts = [];
  for (const { slot, table } of tables) parts.push(slot, ...table.counts, ...table.symbols);
  return parts;
};

/**
 * A baseline JPEG of a picture. Grey pictures (1 channel) are written as one component; colour as
 * YCbCr with colour at half resolution both ways. Alpha, if any, is dropped.
 */
export const encodeJpeg = ({ width, height, channels, data }, quality = 88) => {
  const grey = channels === 1;
  const lumaQuant = scaledQuant(LUMA_QUANT, quality);
  const chromaQuant = scaledQuant(CHROMA_QUANT, quality);
  const dcLuma = huffmanCodes(DC_LUMA);
  const acLuma = huffmanCodes(AC_LUMA);
  const dcChroma = huffmanCodes(DC_CHROMA);
  const acChroma = huffmanCodes(AC_CHROMA);
  const plane = (index) => {
    // A full-resolution plane of Y, Cb or Cr (or the grey channel), level-shifted.
    const out = new Float32Array(width * height);
    for (let pixel = 0; pixel < width * height; pixel += 1) {
      if (grey) {
        out[pixel] = data[pixel] - 128;
        continue;
      }
      const r = data[pixel * channels];
      const g = data[pixel * channels + 1];
      const b = data[pixel * channels + 2];
      if (index === 0) out[pixel] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
      else if (index === 1) out[pixel] = -0.168736 * r - 0.331264 * g + 0.5 * b;
      else out[pixel] = 0.5 * r - 0.418688 * g - 0.081312 * b;
    }
    return out;
  };
  const luma = plane(0);
  const blue = grey ? null : plane(1);
  const red = grey ? null : plane(2);
  const at = (source, x, y) => source[Math.min(height - 1, y) * width + Math.min(width - 1, x)];
  const writer = new BitWriter();
  const block = new Float64Array(64);
  const mcu = grey ? 8 : 16;
  let dcY = 0;
  let dcCb = 0;
  let dcCr = 0;
  for (let top = 0; top < height; top += mcu) {
    for (let left = 0; left < width; left += mcu) {
      for (let part = 0; part < (grey ? 1 : 4); part += 1) {
        const ox = left + (part & 1) * 8;
        const oy = top + (part >> 1) * 8;
        for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) block[y * 8 + x] = at(luma, ox + x, oy + y);
        dcY = encodeBlock(block, lumaQuant, dcY, dcLuma, acLuma, writer);
      }
      if (grey) continue;
      for (const [source, which] of [[blue, 0], [red, 1]]) {
        for (let y = 0; y < 8; y += 1) {
          for (let x = 0; x < 8; x += 1) {
            const sx = left + x * 2;
            const sy = top + y * 2;
            block[y * 8 + x] = (at(source, sx, sy) + at(source, sx + 1, sy) + at(source, sx, sy + 1) + at(source, sx + 1, sy + 1)) / 4;
          }
        }
        if (which === 0) dcCb = encodeBlock(block, chromaQuant, dcCb, dcChroma, acChroma, writer);
        else dcCr = encodeBlock(block, chromaQuant, dcCr, dcChroma, acChroma, writer);
      }
    }
  }
  writer.flush();
  const jfif = [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
  const quantBody = grey
    ? [0, ...ZIGZAG.map((index) => lumaQuant[index])]
    : [0, ...ZIGZAG.map((index) => lumaQuant[index]), 1, ...ZIGZAG.map((index) => chromaQuant[index])];
  const frame = [8, height >> 8, height & 255, width >> 8, width & 255];
  if (grey) frame.push(1, 1, 0x11, 0);
  else frame.push(3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1);
  const huffman = grey
    ? huffmanSegmentBody([{ slot: 0x00, table: DC_LUMA }, { slot: 0x10, table: AC_LUMA }])
    : huffmanSegmentBody([
      { slot: 0x00, table: DC_LUMA }, { slot: 0x10, table: AC_LUMA },
      { slot: 0x01, table: DC_CHROMA }, { slot: 0x11, table: AC_CHROMA },
    ]);
  const scan = grey ? [1, 1, 0x00, 0, 63, 0] : [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0];
  return new Uint8Array(Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xffe0, jfif),
    segment(0xffdb, quantBody),
    segment(0xffc0, frame),
    segment(0xffc4, huffman),
    segment(0xffda, scan),
    Buffer.from(writer.bytes),
    Buffer.from([0xff, 0xd9]),
  ]));
};

// ---- Picture operations ----

/** The picture at 1/factor of its size each way, by averaging; colour is weighted by alpha. */
export const downscale = (picture, factor) => {
  if (factor === 1) return picture;
  const { width, height, channels, data } = picture;
  const outWidth = Math.ceil(width / factor);
  const outHeight = Math.ceil(height / factor);
  const out = new Uint8Array(outWidth * outHeight * channels);
  const hasAlpha = channels === 4 || channels === 2;
  const alphaAt = channels - 1;
  const sums = new Float64Array(channels);
  for (let oy = 0; oy < outHeight; oy += 1) {
    for (let ox = 0; ox < outWidth; ox += 1) {
      sums.fill(0);
      let count = 0;
      let alphaSum = 0;
      for (let y = oy * factor; y < Math.min(height, (oy + 1) * factor); y += 1) {
        for (let x = ox * factor; x < Math.min(width, (ox + 1) * factor); x += 1) {
          const at = (y * width + x) * channels;
          const weight = hasAlpha ? data[at + alphaAt] / 255 : 1;
          for (let c = 0; c < channels; c += 1) {
            if (hasAlpha && c === alphaAt) continue;
            sums[c] += data[at + c] * weight;
          }
          alphaSum += weight;
          count += 1;
        }
      }
      const at = (oy * outWidth + ox) * channels;
      for (let c = 0; c < channels; c += 1) {
        if (hasAlpha && c === alphaAt) out[at + c] = Math.round((alphaSum / count) * 255);
        else out[at + c] = alphaSum > 0 ? Math.round(sums[c] / alphaSum) : 0;
      }
    }
  }
  return { width: outWidth, height: outHeight, channels, data: out };
};

/** Some channels of a picture, as a picture of their own. */
export const pickChannels = (picture, indices) => {
  const { width, height, channels, data } = picture;
  const out = new Uint8Array(width * height * indices.length);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    indices.forEach((index, at) => {
      out[pixel * indices.length + at] = data[pixel * channels + index];
    });
  }
  return { width, height, channels: indices.length, data: out };
};

/**
 * Gives every texel `used` leaves out a colour from the texels near it that are used: first the
 * average of used neighbours, ring by ring for `rings` rings, then the average of ever larger squares.
 * The colours a surface shows stay as they are; filtering and mip levels near its edges stop pulling
 * in whatever filled the rest of the picture (black, a logo).
 */
export const fillUnused = (picture, used, rings = 8) => {
  const { width, height, channels } = picture;
  const data = new Uint8Array(picture.data);
  let known = new Uint8Array(used);
  const sums = new Float64Array(channels);
  for (let ring = 0; ring < rings; ring += 1) {
    const next = new Uint8Array(known);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const pixel = y * width + x;
        if (known[pixel]) continue;
        sums.fill(0);
        let count = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const neighbour = ny * width + nx;
            if (!known[neighbour]) continue;
            for (let c = 0; c < channels; c += 1) sums[c] += data[neighbour * channels + c];
            count += 1;
          }
        }
        if (!count) continue;
        for (let c = 0; c < channels; c += 1) data[pixel * channels + c] = Math.round(sums[c] / count);
        next[pixel] = 1;
      }
    }
    known = next;
  }
  // Coarser and coarser averages of what is known (the first made straight from the picture), then
  // each unknown texel takes the finest one that has any.
  const levels = [];
  let fineWidth = width;
  let fineHeight = height;
  while (fineWidth > 1 || fineHeight > 1) {
    const coarseWidth = Math.ceil(fineWidth / 2);
    const coarseHeight = Math.ceil(fineHeight / 2);
    const levelSums = new Float32Array(coarseWidth * coarseHeight * channels);
    const counts = new Float32Array(coarseWidth * coarseHeight);
    const fine = levels[levels.length - 1];
    for (let y = 0; y < fineHeight; y += 1) {
      for (let x = 0; x < fineWidth; x += 1) {
        const from = y * fineWidth + x;
        const to = (y >> 1) * coarseWidth + (x >> 1);
        if (fine) {
          counts[to] += fine.counts[from];
          for (let c = 0; c < channels; c += 1) levelSums[to * channels + c] += fine.sums[from * channels + c];
        } else if (known[from]) {
          counts[to] += 1;
          for (let c = 0; c < channels; c += 1) levelSums[to * channels + c] += data[from * channels + c];
        }
      }
    }
    levels.push({ width: coarseWidth, sums: levelSums, counts });
    fineWidth = coarseWidth;
    fineHeight = coarseHeight;
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x;
      if (known[pixel]) continue;
      for (let level = 0; level < levels.length; level += 1) {
        const { width: levelWidth, sums: levelSums, counts } = levels[level];
        const at = (y >> (level + 1)) * levelWidth + (x >> (level + 1));
        if (!counts[at]) continue;
        for (let c = 0; c < channels; c += 1) data[pixel * channels + c] = Math.round(levelSums[at * channels + c] / counts[at]);
        break;
      }
    }
  }
  return { ...picture, data };
};

/**
 * Paints over the texels `keep` leaves out with a smooth surface drawn between the texels around
 * them, as if the shading went on underneath: for taking a print off a picture of cloth.
 */
export const paintOver = (picture, keep, passes = 400) => {
  const { width, height, channels } = picture;
  const data = Float32Array.from(fillUnused(picture, keep, 2).data);
  const free = [];
  for (let pixel = 0; pixel < width * height; pixel += 1) if (!keep[pixel]) free.push(pixel);
  for (let pass = 0; pass < passes; pass += 1) {
    for (const pixel of free) {
      const x = pixel % width;
      const y = (pixel - x) / width;
      const neighbours = [];
      if (x > 0) neighbours.push(pixel - 1);
      if (x < width - 1) neighbours.push(pixel + 1);
      if (y > 0) neighbours.push(pixel - width);
      if (y < height - 1) neighbours.push(pixel + width);
      for (let c = 0; c < channels; c += 1) {
        let sum = 0;
        for (const neighbour of neighbours) sum += data[neighbour * channels + c];
        data[pixel * channels + c] = sum / neighbours.length;
      }
    }
  }
  return { ...picture, data: Uint8Array.from(data, (value) => Math.round(value)) };
};

/** Marks the texels inside any of `triangles` (texture coordinates, three pairs each, v up). */
export const coverage = (width, height, triangles, grow = 2) => {
  const mask = new Uint8Array(width * height);
  for (let at = 0; at < triangles.length; at += 6) {
    const xs = [triangles[at] * width, triangles[at + 2] * width, triangles[at + 4] * width];
    const ys = [(1 - triangles[at + 1]) * height, (1 - triangles[at + 3]) * height, (1 - triangles[at + 5]) * height];
    const minX = Math.max(0, Math.floor(Math.min(...xs)));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(...xs)));
    const minY = Math.max(0, Math.floor(Math.min(...ys)));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(...ys)));
    const area = (xs[1] - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (ys[1] - ys[0]);
    if (Math.abs(area) < 1e-12) continue;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((xs[1] - px) * (ys[2] - py) - (xs[2] - px) * (ys[1] - py)) / area;
        const w1 = ((xs[2] - px) * (ys[0] - py) - (xs[0] - px) * (ys[2] - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 >= -1e-6 && w1 >= -1e-6 && w2 >= -1e-6) mask[y * width + x] = 1;
      }
    }
  }
  for (let ring = 0; ring < grow; ring += 1) {
    const grown = new Uint8Array(mask);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (mask[y * width + x]) continue;
        if ((x > 0 && mask[y * width + x - 1]) || (x < width - 1 && mask[y * width + x + 1])
          || (y > 0 && mask[(y - 1) * width + x]) || (y < height - 1 && mask[(y + 1) * width + x])) grown[y * width + x] = 1;
      }
    }
    mask.set(grown);
  }
  return mask;
};
