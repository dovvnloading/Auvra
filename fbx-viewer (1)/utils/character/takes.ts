import { FACE_SHAPES, SPEECH_SHAPES, faceShapeNamed, type FaceMix } from '../../runtime/face/faceNames';
import { mouthOfSound, type HeardSound } from '../../runtime/face/mouthFromSound';
import { mouthOfLine, spokenLine } from '../../runtime/face/spokenText';
import { performing, type Movement } from './movements';

/**
 * What a face does over a stretch of time: a line it says, a voice it speaks with, or a performance recorded by face
 * tracking. Those kept with a character are saved with it, each as an animation of the model.
 */
export interface Take {
  id: string;
  name: string;
  seconds: number;
  /** The shapes of the face it uses, by their names (runtime/face/faceNames.ts). */
  shapes: readonly string[];
  /** How much of each there is, TAKE_RATE times a second: a byte each, one moment after another, in base 64. */
  frames: string;
  /** How the head is turned at each of those moments: down, to its left and tilted to its left, a signed byte each, in half degrees. */
  head: string | null;
}

export const NO_TAKES: readonly Take[] = [];
export const TAKE_RATE = 30;
export const MOST_TAKES = 12;
export const LONGEST_TAKE = 60;
export const LONGEST_NAME = 40;
/** The most a head is turned by one, in degrees. */
const MOST_TURN = 60;

const SHAPES: ReadonlySet<string> = new Set([...FACE_SHAPES, ...SPEECH_SHAPES].map(({ name }) => name));

const toText = (bytes: Uint8Array): string => {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
};
const toBytes = (text: string): Uint8Array => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

const framesIn = (seconds: number): number => Math.max(2, Math.round(seconds * TAKE_RATE) + 1);

/** A take from what the face does at each moment of it. Shapes hardly used are left out. */
const takeOf = (name: string, seconds: number, at: (seconds: number) => { face: FaceMix; head?: readonly [number, number, number] }): Take => {
  const long = Math.min(LONGEST_TAKE, seconds);
  const moments = Array.from({ length: framesIn(long) }, (_, frame) => at(frame / TAKE_RATE));
  const most = new Map<string, number>();
  for (const { face } of moments) for (const [shape, amount] of Object.entries(face)) if (SHAPES.has(shape)) most.set(shape, Math.max(most.get(shape) ?? 0, amount));
  const shapes = [...most].filter(([, amount]) => amount > 0.015).map(([shape]) => shape).sort();
  const frames = Uint8Array.from(moments.flatMap(({ face }) => shapes.map((shape) => Math.round(255 * Math.min(1, Math.max(0, face[shape] ?? 0))))));
  const turned = moments.some(({ head }) => head?.some((degrees) => Math.abs(degrees) > 0.3));
  const head = turned ? Int8Array.from(moments.flatMap(({ head: turn = [0, 0, 0] }) => turn.map((degrees) => Math.round(2 * Math.min(MOST_TURN, Math.max(-MOST_TURN, degrees)))))) : null;
  return {
    id: crypto.randomUUID(),
    name: name.trim().replace(/\s+/g, ' ').slice(0, LONGEST_NAME) || 'Take',
    seconds: (moments.length - 1) / TAKE_RATE,
    shapes,
    frames: toText(frames),
    head: head && toText(new Uint8Array(head.buffer)),
  };
};

/** Speech a face makes by its mouth: the rest of the face goes along with how loud it is, and the head nods a little. */
const spoken = (name: string, seconds: number, mouthAt: (seconds: number, out: Record<string, number>) => number): Take => {
  const step = 1 / TAKE_RATE;
  let brows = 0;
  return takeOf(name, seconds, (now) => {
    const face: Record<string, number> = {};
    const loud = Math.min(1, mouthAt(now, face));
    brows += (loud - brows) * (1 - Math.exp(-step / 0.22));
    const lift = 0.2 * brows * (0.6 + 0.4 * Math.sin(now * 2.3));
    const sway = (often: number, from: number) => Math.sin(now * often + from) * brows;
    return { face: { ...face, browInnerUp: lift, browOuterUpLeft: lift * 0.8, browOuterUpRight: lift * 0.8 }, head: [2 * sway(5.1, 0.4) + 1.2 * sway(8.3, 2), 2.6 * sway(1.7, 1.1), 1.4 * sway(1.1, 3)] };
  });
};

/** A line said by nobody's voice but this face. */
export const takeOfLine = (text: string): Take | null => {
  const line = spokenLine(text);
  return line.sounds.length ? spoken(text, line.seconds + 0.25, (now, out) => mouthOfLine(line, now, out)) : null;
};

/** A voice said along with. */
export const takeOfSound = (name: string, sound: HeardSound): Take => {
  const mouth = mouthOfSound(sound);
  const before: Record<string, number> = {};
  return spoken(name, mouth.seconds, (now, out) => {
    const heard: Record<string, number> = {};
    const loud = mouth.at(now + 0.03, heard);
    // What is heard changes faster than lips do.
    for (const shape of new Set([...Object.keys(before), ...Object.keys(heard)])) {
      const [was, to] = [before[shape] ?? 0, Math.min(1, heard[shape] ?? 0)];
      before[shape] = was + (to - was) * (shape === 'viseme_PP' && to > was ? 0.85 : 0.55);
      if (before[shape] > 0.01) out[shape] = before[shape];
      else delete before[shape];
    }
    return loud;
  });
};

/** The moment a row of a recording is of, in seconds: by a clock with frames (01:02:03:04.567), or a number. */
const momentOf = (cell: string, rate: number): number => {
  const parts = cell.trim().split(/[:;]/).map(Number);
  if (parts.some((part) => !Number.isFinite(part))) return Number.NaN;
  if (parts.length === 1) return parts[0];
  const [frames, ...rest] = parts.length === 4 ? parts.reverse() : [0, ...parts.reverse()];
  return frames / rate + rest.reduce((sum, part, at) => sum + part * 60 ** at, 0);
};

/**
 * A performance recorded by face tracking: a table (CSV) with a column for each of the 52 shapes by its name, and maybe
 * the time and how the head is turned. Throws, with why, when it is not one.
 */
export const takeOfRecording = (name: string, text: string): Take => {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
  const by = ['\t', ';', ','].find((mark) => lines[0]?.includes(mark)) ?? ',';
  const heads = (lines[0] ?? '').split(by).map((cell) => cell.trim().replace(/^"|"$/g, ''));
  const columns = heads.map((head, at) => ({ at, shape: faceShapeNamed(head) })).filter((column): column is { at: number; shape: string } => column.shape !== null);
  if (columns.length < 5) throw new Error('That file has no columns named as face tracking names the shapes of a face (eyeBlinkLeft, jawOpen and so on).');
  const rows = lines.slice(1).map((line) => line.split(by)).filter((cells) => columns.some(({ at }) => cells[at]?.trim()));
  if (rows.length < 2) throw new Error('That file has the names of the shapes but no moments recorded.');

  const clock = heads.findIndex((head) => /^time/i.test(head));
  const frameParts = clock < 0 ? [] : rows.map((cells) => Number((cells[clock] ?? '').split(/[:;]/)[3])).filter(Number.isFinite);
  const most = Math.max(0, ...frameParts);
  const rate = [24, 25, 30, 60, 120].find((each) => most < each) ?? 60;
  let times = clock < 0 ? [] : rows.map((cells) => momentOf(cells[clock] ?? '', rate));
  const whole = times.length ? times[times.length - 1] - times[0] : Number.NaN;
  // Some count in milliseconds. A clock that stands still or goes back is no clock.
  if (whole / rows.length > 1) times = times.map((time) => time / 1000);
  const goes = times.length > 1 && times.every((time, at) => Number.isFinite(time) && (!at || time >= times[at - 1])) && whole > 0;
  if (!goes) times = rows.map((_, at) => at / 60);
  const [start, end] = [times[0], times[times.length - 1]];

  const number = (cells: readonly string[], at: number): number => { const value = Number(cells[at]); return Number.isFinite(value) ? value : 0; };
  const largest = Math.max(...rows.map((cells) => Math.max(...columns.map(({ at }) => number(cells, at)))));
  const scale = largest > 2 ? 0.01 : 1;
  const turns = ['pitch', 'yaw', 'roll'].map((turn) => heads.findIndex((head) => head.toLowerCase() === `head${turn}`));
  const turned = turns.some((at) => at >= 0);
  const farthest = Math.max(0, ...rows.map((cells) => Math.max(...turns.map((at) => Math.abs(number(cells, at))))));
  const degrees = farthest <= 1.6 ? 180 / Math.PI : 1;

  let row = 0;
  return takeOf(name, end - start, (now) => {
    while (row < rows.length - 2 && times[row + 1] - start <= now) row += 1;
    const share = Math.min(1, Math.max(0, (now + start - times[row]) / Math.max(1e-6, times[row + 1] - times[row])));
    const between = (at: number) => number(rows[row], at) * (1 - share) + number(rows[row + 1], at) * share;
    return {
      face: Object.fromEntries(columns.map(({ at, shape }) => [shape, between(at) * scale])),
      ...(turned ? { head: turns.map((at) => (at < 0 ? 0 : between(at) * degrees)) as [number, number, number] } : {}),
    };
  });
};

const opened = new WeakMap<Take, { frames: Uint8Array; head: Int8Array | null }>();
const openedTake = (take: Take): { frames: Uint8Array; head: Int8Array | null } => {
  let open = opened.get(take);
  if (!open) {
    const head = take.head === null ? null : toBytes(take.head);
    opened.set(take, open = { frames: toBytes(take.frames), head: head && new Int8Array(head.buffer) });
  }
  return open;
};

const momentIn = (values: Uint8Array | Int8Array, wide: number, frames: number, seconds: number): number[] => {
  const at = Math.min(frames - 1, Math.max(0, seconds * TAKE_RATE));
  const from = Math.min(frames - 2, Math.floor(at));
  const between = at - from;
  return Array.from({ length: wide }, (_, column) => values[from * wide + column] * (1 - between) + values[(from + 1) * wide + column] * between);
};

/** What the face does at a moment of a take. */
export const faceOfTake = (take: Take, seconds: number): FaceMix => {
  const amounts = momentIn(openedTake(take).frames, take.shapes.length, framesIn(take.seconds), seconds);
  return Object.fromEntries(take.shapes.map((shape, at) => [shape, amounts[at] / 255]));
};

/** How the head is turned then, in degrees: down, to its left and tilted. */
export const headOfTake = (take: Take, seconds: number): readonly number[] => {
  const { head } = openedTake(take);
  return head ? momentIn(head, 3, framesIn(take.seconds), seconds).map((half) => half / 2) : [0, 0, 0];
};

const movements = new WeakMap<Take, Movement>();

/** The character doing a take: it stands and breathes, and its head and face are the take's. */
export const movementOfTake = (take: Take): Movement => {
  let movement = movements.get(take);
  if (!movement) {
    const looks = take.shapes.some((shape) => shape.startsWith('eyeLook'));
    movements.set(take, movement = performing({
      id: `take:${take.id}`, label: take.name, seconds: take.seconds, looks,
      face: (seconds) => faceOfTake(take, seconds), head: (seconds) => headOfTake(take, seconds) as [number, number, number],
    }));
  }
  return movement;
};

/** The takes a stored recipe holds, those that are whole. */
export const readTakes = (stored: unknown): readonly Take[] => {
  if (!Array.isArray(stored)) return NO_TAKES;
  const takes = stored.slice(0, MOST_TAKES).flatMap((one: unknown): Take[] => {
    const { id, name, seconds, shapes, frames, head } = (one && typeof one === 'object' ? one : {}) as Record<string, unknown>;
    if (typeof id !== 'string' || typeof name !== 'string' || typeof seconds !== 'number' || !(seconds > 0 && seconds <= LONGEST_TAKE + 1) || typeof frames !== 'string') return [];
    if (!Array.isArray(shapes) || !shapes.every((shape): shape is string => typeof shape === 'string' && SHAPES.has(shape))) return [];
    const take: Take = { id: id.slice(0, 64), name: name.slice(0, LONGEST_NAME), seconds, shapes, frames, head: typeof head === 'string' ? head : null };
    try {
      const open = openedTake(take);
      const count = framesIn(seconds);
      return open.frames.length === count * shapes.length && (!open.head || open.head.length === count * 3) ? [take] : [];
    } catch {
      // Not base 64.
      return [];
    }
  });
  return takes.length ? takes : NO_TAKES;
};

export const sameTakes = (a: readonly Take[], b: readonly Take[]): boolean => a === b
  || (a.length === b.length && a.every((take, at) => take.id === b[at].id && take.name === b[at].name && take.frames === b[at].frames));
