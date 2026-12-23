import type { FabricBody, FabricFeel, FabricSheet, Fabrics } from './fabric';

/**
 * How a model carries its cloth (fabric.ts): the nets, and the places on the body they lie on, packed into its own data,
 * and with each vertex where on which net it lies.
 */

export const FABRIC_KEY = 'auvraFabric';
/** Four whole numbers a vertex: which sheet it lies on, from 1, or 0 for none; how many columns along that and rows down, in `CLOTH_PARTS`; and 1 where it lies there in two layers. */
export const CLOTH_ATTRIBUTE = '_CLOTH';
export const CLOTH_PARTS = 512;

/** More than these a model of our making does not have. */
const MOST_BONES = 255;
const MOST_SHEETS = 8;
const MOST_PLACES = 4000;
const MOST_POINTS = 16000;

/** Numbers as whole ones of so much each. */
interface Packed { by: number; of: string }

const toText = (bytes: Uint8Array): string => {
  let text = '';
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return btoa(text);
};

/** The bytes of a text, or null if it does not hold so many. */
const toBytes = (text: unknown, count: number): Uint8Array | null => {
  if (typeof text !== 'string' || text.length !== Math.ceil(count / 3) * 4) return null;
  try {
    const bytes = Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
    return bytes.length === count ? bytes : null;
  } catch {
    return null;
  }
};

const pack = (values: Float32Array): Packed => {
  const most = values.reduce((so, value) => Math.max(so, Math.abs(value)), 0) || 1;
  const by = most / 32767;
  const view = new DataView(new ArrayBuffer(values.length * 2));
  values.forEach((value, at) => view.setInt16(at * 2, Math.round(value / by), true));
  return { by, of: toText(new Uint8Array(view.buffer)) };
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isWithin = (value: unknown, least: number, most: number): value is number => typeof value === 'number' && value >= least && value <= most;
const isCount = (value: unknown, least: number, most: number): value is number => Number.isInteger(value) && isWithin(value, least, most);

const unpack = (packed: unknown, count: number): Float32Array | null => {
  if (!isRecord(packed) || !isWithin(packed.by, 0, 1)) return null;
  const bytes = toBytes(packed.of, count * 2);
  if (!bytes) return null;
  const view = new DataView(bytes.buffer);
  return Float32Array.from({ length: count }, (_, at) => view.getInt16(at * 2, true) * (packed.by as number));
};

const FEEL: readonly (readonly [name: keyof FabricFeel, least: number, most: number])[] = [
  ['weight', 0.01, 10], ['stiff', 0.001, 2], ['shears', 1, 1e6], ['grips', 0, 10], ['thick', 0, 0.1], ['shaped', 0, 1e5], ['keeps', 0, 1],
];

const holdOf = ({ bones, shares }: Pick<FabricBody, 'bones' | 'shares'>): { bones: string; shares: string } => ({ bones: toText(bones), shares: toText(Uint8Array.from(shares, (share) => Math.round(share * 255))) });

/** The bones that hold so many places and how strongly, all of each place's together 1. */
const readHold = (stored: Record<string, unknown>, count: number, among: number): Pick<FabricBody, 'bones' | 'shares'> | null => {
  const [bones, bytes] = [toBytes(stored.bones, count * 4), toBytes(stored.shares, count * 4)];
  if (!bones || !bytes || bones.some((bone) => bone >= among)) return null;
  const shares = new Float32Array(count * 4);
  for (let at = 0; at < shares.length; at += 4) {
    const sum = bytes[at] + bytes[at + 1] + bytes[at + 2] + bytes[at + 3];
    if (!sum) return null;
    for (let slot = at; slot < at + 4; slot += 1) shares[slot] = bytes[slot] / sum;
  }
  return { bones, shares };
};

/** The cloth of a model as its data has it. */
export const writeFabrics = ({ bones, body, sheets }: Fabrics): Record<string, unknown> => ({
  version: 1,
  bones: [...bones],
  body: { count: body.side.length, places: pack(body.places), normals: pack(body.normals), side: toText(body.side), ...holdOf(body) },
  sheets: sheets.map(({ columns, rows, round, fitted, fits, places, under, feel, ...held }) => ({
    columns, rows, round, fitted, free: fits.length, fits: pack(fits), places: pack(places), under: pack(under), feel: { ...feel }, ...holdOf(held),
  })),
});

const readSheet = (stored: unknown, bones: number, body: number): FabricSheet | null => {
  if (!isRecord(stored)) return null;
  const { columns, rows, round, fitted, free, feel } = stored;
  if (!isCount(columns, 4, 512) || !isCount(rows, 2, 512) || columns * rows > MOST_POINTS || typeof round !== 'boolean') return null;
  const count = columns * rows;
  if (!isCount(fitted, 0, rows - 1) || !isCount(free, 0, count)) return null;
  if (!isRecord(feel) || !FEEL.every(([name, least, most]) => isWithin(feel[name], least, most))) return null;
  const [fits, places, under, held] = [unpack(stored.fits, free), unpack(stored.places, count * 3), unpack(stored.under, body), readHold(stored, count, bones)];
  if (!fits || !places || !under || !held) return null;
  return { columns, rows, round, fitted, fits, places, under, ...held, feel: Object.fromEntries(FEEL.map(([name]) => [name, feel[name]])) as unknown as FabricFeel };
};

/** The cloth in a model's data, or null if there is none that can be read. */
export const readFabrics = (stored: unknown): Fabrics | null => {
  if (!isRecord(stored) || stored.version !== 1 || !isRecord(stored.body) || !Array.isArray(stored.bones) || !Array.isArray(stored.sheets)) return null;
  const bones: unknown[] = stored.bones;
  if (!bones.length || bones.length > MOST_BONES || !bones.every((bone): bone is string => typeof bone === 'string')) return null;
  const { count } = stored.body;
  if (!isCount(count, 1, MOST_PLACES) || !stored.sheets.length || stored.sheets.length > MOST_SHEETS) return null;
  const [places, normals, side, held] = [unpack(stored.body.places, count * 3), unpack(stored.body.normals, count * 3), toBytes(stored.body.side, count), readHold(stored.body, count, bones.length)];
  if (!places || !normals || !side || !held || side.some((one) => one > 1)) return null;
  const sheets = stored.sheets.map((sheet) => readSheet(sheet, bones.length, count));
  if (!sheets.every((sheet): sheet is FabricSheet => sheet !== null)) return null;
  return { bones, body: { places, normals, side, ...held }, sheets };
};
