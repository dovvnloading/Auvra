/**
 * WHAT IS PUT ON A CHARACTER'S SKIN BY HAND
 *
 * Brush strokes and tattoos, scars and dirt, in layers. Each is kept as places on the body as the kit has it before it is
 * shaped (decimetres, Y up, facing +Z), so it stays on the same skin whatever shape the body takes, however it is posed,
 * and however large its pictures are painted. Sizes are millimetres.
 */

/** What a layer is made of. */
export type SubstanceId = 'ink' | 'paint' | 'scar' | 'cut' | 'burn' | 'bruise' | 'pale' | 'birthmark' | 'vein' | 'blood' | 'dirt' | 'wet';

export interface Substance {
  id: SubstanceId;
  label: string;
  hint: string;
  /** The colour it starts in, for what can be of any colour. */
  colour: string | null;
  /** What the brush starts as for it: its size, how soft its edge is and how strongly it goes on. */
  size: number;
  soft: number;
  flow: number;
}

export const SUBSTANCES: readonly Substance[] = [
  { id: 'ink', label: 'Tattoo ink', hint: 'In the skin: it shows through it, darker on dark skin', colour: '#15161a', size: 2.5, soft: 0.15, flow: 1 },
  { id: 'paint', label: 'Paint', hint: 'On the skin: it covers it, in any colour', colour: '#c22f2f', size: 9, soft: 0.25, flow: 0.95 },
  { id: 'scar', label: 'Raised scar', hint: 'Healed skin that stands out', colour: null, size: 3, soft: 0.6, flow: 1 },
  { id: 'cut', label: 'Sunken scar', hint: 'A healed cut, or a pit', colour: null, size: 2.2, soft: 0.6, flow: 1 },
  { id: 'burn', label: 'Burn scar', hint: 'Webbed, shiny, patchy skin', colour: null, size: 16, soft: 0.6, flow: 1 },
  { id: 'bruise', label: 'Bruise', hint: 'Purple in the middle and yellow at the edges', colour: null, size: 16, soft: 1, flow: 0.8 },
  { id: 'pale', label: 'Pale patch', hint: 'Skin that has lost its colour', colour: null, size: 14, soft: 0.4, flow: 1 },
  { id: 'birthmark', label: 'Birthmark', hint: 'Skin of another colour, with an uneven edge', colour: '#7a3f2c', size: 8, soft: 0.3, flow: 0.65 },
  { id: 'vein', label: 'Vein', hint: 'Under the skin and a little raised', colour: null, size: 2, soft: 0.8, flow: 0.8 },
  { id: 'blood', label: 'Blood', hint: 'Wet and dark red', colour: null, size: 6, soft: 0.2, flow: 1 },
  { id: 'dirt', label: 'Dirt', hint: 'Mud, soot or dust', colour: '#4a3522', size: 20, soft: 0.8, flow: 0.8 },
  { id: 'wet', label: 'Sweat', hint: 'A shine, with drops where there is most of it', colour: null, size: 20, soft: 0.9, flow: 0.9 },
];

const SUBSTANCE_OF: ReadonlyMap<string, Substance> = new Map(SUBSTANCES.map((substance) => [substance.id, substance]));
export const substanceOf = (id: SubstanceId): Substance => SUBSTANCE_OF.get(id)!;

/** Where a stroke goes: a place on the unshaped body, and how wide the stroke is there (a share of its size, for pens pressed harder and lighter). */
export type StrokePoint = readonly [number, number, number, number];

export interface Stroke {
  points: readonly StrokePoint[];
  /** From its middle to its edge. */
  size: number;
  /** 0 for a sharp edge, 1 for one that begins at its middle. */
  soft: number;
  /** How strongly it goes on. */
  flow: number;
  /** As #rrggbb: what it is of has none unless it says so. */
  colour: string;
  /** It takes away what the layer has there. */
  rub: boolean;
  /** The other side of the body gets it too. */
  both: boolean;
}

/** A design put somewhere on the body. */
export interface Placed {
  /** One of the designs (designs.ts): `text` for words, `own` for a picture of one's own. */
  design: string;
  at: readonly [number, number, number];
  /** How wide it is; how high, for one that goes round a limb. */
  size: number;
  /** Degrees it is turned to the right. */
  turn: number;
  /** One colour for all of it, or none for its own. */
  colours: readonly (string | null)[];
  flip: boolean;
  both: boolean;
  /** The words, for `text`, and which letters they are in. */
  words: string;
  letters: string;
  /** The picture, for `own`, as a data URL. */
  picture: string | null;
}

export interface MarkLayer {
  kind: SubstanceId;
  /** A name of one's own, or none. */
  name: string | null;
  /** How much of it shows, 0 to 1. */
  strength: number;
  hidden: boolean;
  /** What was painted by brush, oldest first; none for a layer that is a design. */
  strokes: readonly Stroke[];
  placed: Placed | null;
}

export const NO_MARKS: readonly MarkLayer[] = [];

export const BRUSH_SIZES = { min: 0.4, max: 60 } as const;
export const DESIGN_SIZES = { min: 6, max: 480 } as const;
/** What one character's recipe holds at most. */
export const MOST_LAYERS = 64;
export const MOST_STROKES_IN_LAYER = 600;
export const MOST_POINTS = 480;
export const MOST_LETTERS = 60;
/** A picture of one's own is made smaller than this many characters before it is kept. */
export const MOST_PICTURE = 900_000;

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;
const PICTURE_URL = /^data:image\/(?:png|webp|jpeg);base64,[A-Za-z0-9+/]+=*$/;

const recordOf = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const clamped = (value: unknown, low: number, high: number, fallback: number): number => (isNumber(value) ? Math.min(high, Math.max(low, value)) : fallback);
const colourOr = <T,>(value: unknown, fallback: T): string | T => (typeof value === 'string' && HEX_COLOUR.test(value) ? value.toLowerCase() : fallback);

/** The body fits well inside this many decimetres of its middle. */
const FARTHEST = 12;
const readPlace = (value: unknown): readonly [number, number, number] | null => (
  Array.isArray(value) && value.length >= 3 && value.slice(0, 3).every((part) => isNumber(part) && Math.abs(part) < FARTHEST) ? [value[0], value[1], value[2]] : null
);

const readStroke = (stored: unknown, { colour, size, soft, flow }: Substance): Stroke | null => {
  const source = recordOf(stored);
  if (!Array.isArray(source.points)) return null;
  const points = source.points.slice(0, MOST_POINTS).flatMap((point: unknown): StrokePoint[] => {
    const place = readPlace(point);
    return place ? [[...place, clamped((point as unknown[])[3], 0.05, 1, 1)]] : [];
  });
  if (!points.length) return null;
  return {
    points,
    size: clamped(source.size, BRUSH_SIZES.min, BRUSH_SIZES.max, size),
    soft: clamped(source.soft, 0, 1, soft),
    flow: clamped(source.flow, 0, 1, flow),
    colour: colourOr(source.colour, colour ?? '#000000'),
    rub: source.rub === true,
    both: source.both === true,
  };
};

const readPlaced = (stored: unknown): Placed | null => {
  const source = recordOf(stored);
  const at = readPlace(source.at);
  if (!at || typeof source.design !== 'string' || source.design.length > 40) return null;
  const picture = typeof source.picture === 'string' && source.picture.length <= MOST_PICTURE && PICTURE_URL.test(source.picture) ? source.picture : null;
  if (source.design === 'own' && !picture) return null;
  return {
    design: source.design,
    at,
    size: clamped(source.size, DESIGN_SIZES.min, DESIGN_SIZES.max, 60),
    turn: clamped(source.turn, -180, 180, 0),
    colours: Array.isArray(source.colours) ? source.colours.slice(0, 8).map((colour: unknown) => colourOr(colour, null)) : [],
    flip: source.flip === true,
    both: source.both === true,
    words: typeof source.words === 'string' ? source.words.slice(0, MOST_LETTERS) : '',
    letters: typeof source.letters === 'string' ? source.letters.slice(0, 40) : '',
    picture,
  };
};

/** The marks of a stored recipe, without anything that is not one. */
export const readMarks = (stored: unknown): readonly MarkLayer[] => {
  if (!Array.isArray(stored)) return NO_MARKS;
  const layers = stored.slice(0, MOST_LAYERS).flatMap((one: unknown): MarkLayer[] => {
    const source = recordOf(one);
    const substance = typeof source.kind === 'string' ? SUBSTANCE_OF.get(source.kind) : undefined;
    if (!substance) return [];
    const placed = source.placed ? readPlaced(source.placed) : null;
    const strokes = placed || !Array.isArray(source.strokes) ? [] : source.strokes.slice(0, MOST_STROKES_IN_LAYER).flatMap((stroke: unknown) => readStroke(stroke, substance) ?? []);
    if (!placed && !strokes.length) return [];
    return [{
      kind: substance.id,
      name: typeof source.name === 'string' && source.name.trim() ? source.name.trim().slice(0, 40) : null,
      strength: clamped(source.strength, 0, 1, 1),
      hidden: source.hidden === true,
      strokes,
      placed,
    }];
  });
  return layers.length ? layers : NO_MARKS;
};

const sameList = <T,>(a: readonly T[], b: readonly T[], same: (one: T, other: T) => boolean): boolean => a === b || (a.length === b.length && a.every((one, at) => one === b[at] || same(one, b[at])));
const equal = (a: unknown, b: unknown): boolean => a === b;

const sameStroke = (a: Stroke, b: Stroke): boolean => (
  a.size === b.size && a.soft === b.soft && a.flow === b.flow && a.colour === b.colour && a.rub === b.rub && a.both === b.both
  && sameList(a.points, b.points, (one, other) => sameList(one, other, equal))
);

const samePlaced = (a: Placed | null, b: Placed | null): boolean => a === b || (!!a && !!b
  && a.design === b.design && a.size === b.size && a.turn === b.turn && a.flip === b.flip && a.both === b.both && a.words === b.words && a.letters === b.letters && a.picture === b.picture
  && sameList(a.at, b.at, equal) && sameList(a.colours, b.colours, equal));

export const sameLayer = (a: MarkLayer, b: MarkLayer): boolean => a === b || (
  a.kind === b.kind && a.name === b.name && a.strength === b.strength && a.hidden === b.hidden && samePlaced(a.placed, b.placed) && sameList(a.strokes, b.strokes, sameStroke)
);

export const sameMarks = (a: readonly MarkLayer[], b: readonly MarkLayer[]): boolean => sameList(a, b, sameLayer);

/** The marks with one layer changed, or taken away for null. */
export const withLayer = (marks: readonly MarkLayer[], at: number, change: Partial<MarkLayer> | null): readonly MarkLayer[] => (
  change ? marks.map((layer, index) => (index === at ? { ...layer, ...change } : layer)) : marks.filter((_, index) => index !== at)
);

/**
 * The marks with strokes painted on: on the layer `on` if it is painted with the same, or else on a new one over the
 * rest. Says which layer they are on, or null where no more fit.
 */
export const withStrokes = (marks: readonly MarkLayer[], on: number | null, kind: SubstanceId, strokes: readonly Stroke[]): { marks: readonly MarkLayer[]; at: number } | null => {
  const layer = on === null ? undefined : marks[on];
  if (layer && !layer.placed && layer.kind === kind && layer.strokes.length + strokes.length <= MOST_STROKES_IN_LAYER) {
    // Painting on a layer that was hidden shows it.
    return { marks: withLayer(marks, on!, { strokes: [...layer.strokes, ...strokes], hidden: false }), at: on! };
  }
  if (marks.length >= MOST_LAYERS || strokes.some(({ rub }) => rub)) return null;
  return { marks: [...marks, { kind, name: null, strength: 1, hidden: false, strokes, placed: null }], at: marks.length };
};

/** The marks with a layer moved to another place among them. */
export const movedLayer = (marks: readonly MarkLayer[], from: number, to: number): readonly MarkLayer[] => {
  const kept = marks.filter((_, index) => index !== from);
  return [...kept.slice(0, to), marks[from], ...kept.slice(to)];
};

/** A place on the other side of the body. */
export const otherSide = ([x, y, z]: readonly [number, number, number, ...number[]]): [number, number, number] => [-x, y, z];

/** Rounds a place to a hundredth of a millimetre, so that a recipe is no longer than it has to be. */
export const tidyPlace = (place: readonly [number, number, number]): [number, number, number] => place.map((value) => Math.round(value * 1e4) / 1e4) as [number, number, number];

/**
 * A stroke's places without those a line through the others passes near enough: `slack` is how far off it may, in
 * decimetres.
 */
export const thinnedPoints = (points: readonly StrokePoint[], slack: number): readonly StrokePoint[] => {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const spans: [number, number][] = [[0, points.length - 1]];
  while (spans.length) {
    const [from, to] = spans.pop()!;
    const [a, b] = [points[from], points[to]];
    const way = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const long = way[0] ** 2 + way[1] ** 2 + way[2] ** 2;
    let worst = slack;
    let at = 0;
    for (let index = from + 1; index < to; index += 1) {
      const p = points[index];
      const along = long ? Math.min(1, Math.max(0, ((p[0] - a[0]) * way[0] + (p[1] - a[1]) * way[1] + (p[2] - a[2]) * way[2]) / long)) : 0;
      const off = Math.hypot(p[0] - a[0] - way[0] * along, p[1] - a[1] - way[1] * along, p[2] - a[2] - way[2] * along, (p[3] - (a[3] + (b[3] - a[3]) * along)) * slack * 6);
      if (off > worst) [worst, at] = [off, index];
    }
    if (!at) continue;
    keep[at] = 1;
    spans.push([from, at], [at, to]);
  }
  return points.filter((_, index) => keep[index]);
};
