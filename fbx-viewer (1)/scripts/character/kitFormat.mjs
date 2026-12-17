// Writes the character kit container: "AVCK", a version, a JSON manifest and a binary part whose
// sections the manifest points into. The whole file is gzipped. utils/character/kit.ts reads it.
import zlib from 'node:zlib';

export const KIT_MAGIC = 'AVCK';
export const KIT_VERSION = 1;
/** Shape offsets are stored in steps of this many decimetres (a tenth of a millimetre). */
export const SHAPE_STEP = 0.001;

/** Collects binary sections, each starting on an 8-byte boundary. */
export class SectionWriter {
  constructor() {
    this.parts = [];
    this.length = 0;
  }

  /** Adds bytes (or a typed array's bytes) and returns where they are. */
  add(data) {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const padding = (8 - (this.length % 8)) % 8;
    if (padding) {
      this.parts.push(new Uint8Array(padding));
      this.length += padding;
    }
    const section = { at: this.length, bytes: bytes.byteLength };
    this.parts.push(bytes);
    this.length += bytes.byteLength;
    return section;
  }

  bytes() {
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const part of this.parts) {
      out.set(part, at);
      at += part.byteLength;
    }
    return out;
  }
}

/** Unsigned LEB128 numbers, appended to `out` (an array of bytes). */
export const pushVarint = (out, value) => {
  let rest = value;
  while (rest >= 0x80) {
    out.push((rest & 0x7f) | 0x80);
    rest = Math.floor(rest / 128);
  }
  out.push(rest);
};

const zigzag = (value) => (value >= 0 ? value * 2 : -value * 2 - 1);

/** Add-on fitting weights and offsets are written with five decimals, texture positions with six. */
export const FIT_STEP = 1e-5;
export const UV_STEP = 1e-6;
/** Places on body triangles (as weights) and the gaps cloth keeps off the skin (decimetres) are stored in this step. */
export const CLEAR_STEP = 2e-4;

/** The whole number of steps a value is. Throws if it is not one, so nothing is rounded away. */
export const wholeSteps = (value, step, what) => {
  const steps = Math.round(value / step);
  if (Math.abs(steps * step - value) > step * 1e-3) throw new Error(`${what}: ${value} is finer than ${step}`);
  return steps;
};

/**
 * Columns of whole numbers, one after another, each number a varint of its zigzag form. A column
 * marked `delta` stores each number as its change from the one before.
 */
export const encodeColumns = (columns) => {
  const out = [];
  for (const { values, delta } of columns) {
    let previous = 0;
    for (const value of values) {
      pushVarint(out, zigzag(delta ? value - previous : value));
      previous = value;
    }
  }
  return Uint8Array.from(out);
};

/**
 * One shape, given as whole steps for every kit vertex (x, y, z per vertex): the count of vertices
 * it moves, the gaps between their indices, then each axis's steps, all as varints.
 */
export const encodeShape = (steps) => {
  const moved = [];
  for (let vertex = 0; vertex < steps.length / 3; vertex += 1) {
    if (steps[vertex * 3] || steps[vertex * 3 + 1] || steps[vertex * 3 + 2]) moved.push(vertex);
  }
  const out = [];
  pushVarint(out, moved.length);
  let previous = -1;
  for (const vertex of moved) {
    pushVarint(out, vertex - previous - 1);
    previous = vertex;
  }
  for (let axis = 0; axis < 3; axis += 1) {
    for (const vertex of moved) pushVarint(out, zigzag(steps[vertex * 3 + axis]));
  }
  return { bytes: Uint8Array.from(out), moved: moved.length };
};

/** The finished, gzipped kit file. */
export const writeKit = (manifest, sections) => {
  const json = Buffer.from(JSON.stringify(manifest), 'utf8');
  const head = Buffer.alloc(12);
  head.write(KIT_MAGIC, 0, 'latin1');
  head.writeUInt32LE(KIT_VERSION, 4);
  head.writeUInt32LE(json.length, 8);
  const padding = (8 - ((12 + json.length) % 8)) % 8;
  const body = Buffer.concat([head, json, Buffer.alloc(padding), Buffer.from(sections.bytes())]);
  return zlib.gzipSync(body, { level: 9 });
};
