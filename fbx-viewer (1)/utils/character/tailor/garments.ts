import type { ClothPattern } from '../clothLook';
import type { FinishId } from '../piercings';
import type { CutCloth, Edge, EdgeName, Pattern, SeamName } from './cutting';
import { fabricNamed, type FabricId } from './fabrics';
import type { Loose } from './fitting';
import type { Closing, Finish, Trim } from './sewing';
import { gloves } from './gloves';
import { BAND_VERTICES, WRAP_VERTICES, bowTie, scarf, snood, tie } from './neckwear';
import { FREE_FROM } from './skirts';
import { strap } from './straps';
import type { StripId } from './strips';
import type { Making } from './tailor';

/** The clothes a tailor makes to measure, and how each is cut. Heights are those of the kit's own body, in decimetres. */

/** How a garment is cut, each 0 to 1. */
export interface GarmentShape {
  /** From close to the body to far too large. */
  fit: number;
  length: number;
  sleeves: number;
  /** How far down the neckline goes. */
  neck: number;
  /** From narrow at the bottom to wide. */
  flare: number;
  /** How far its front stands open; 0 is closed. */
  open: number;
}
export type ShapeKey = keyof GarmentShape;

/** Where a tailored garment is worn. */
export type TailoredSlot = 'top' | 'bottom' | 'over' | 'hands' | 'waist' | 'neck';
export const TAILORED_SLOTS: readonly TailoredSlot[] = ['top', 'bottom', 'over', 'hands', 'waist', 'neck'];

const mix = (from: number, to: number, share: number): number => from + (to - from) * share;
const smooth = (value: number, from: number, to: number): number => {
  const share = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

/** A neckline: how high it is in front and behind, how far out it goes over the shoulders, and its shape: 1 a V, 3 round. */
const neckAt = (front: number, back: number, wide: number, power = 3.4): Edge => ({ x, y, z }) => {
  // The hollow between the collarbones would draw the middle of a round one down to a point.
  const hollow = power > 2.5 && z > 0 ? 0.1 * Math.max(0, 1 - x / 0.42) : 0;
  const low = back + (front - back) * smooth(z, -0.35, 0.35) + hollow;
  return low + (5.95 - low) * (x / wide) ** (z > 0 ? power : 2.2) - y;
};
const hemAt = (height: number): Edge => ({ arm, y }) => (arm > 0.5 ? 1 : y - height);
const cuffAt = (down: number): Edge => ({ down: at }) => down - at;
/** Below this much of it, and higher behind than in front. */
const waistAt = (height: number): Edge => ({ y, z }) => height - 0.14 * z - y;
/** Round the shoulder of what has no sleeves; `in_` is how far from the neck the hole begins and `low` how far down it goes. */
const holeAt = (in_: number, low: number): Edge => ({ x, y }) => (Math.hypot((x - in_ - 1.2) / 1.2, (y - (low + 7) / 2) / ((7 - low) / 2)) - 1) * 1.1;
/** Where a front that stands open ends: how far from the middle at the neck and at the hem. */
const openAt = (top: number, low: number, hem: number): Edge => ({ x, y, z, sleeve }) => (z < 0 || sleeve > 0 ? 1 : x - mix(low, top, smooth(y, hem, 5.4)));

const near = (cut: CutCloth, name: EdgeName, reach: number) => {
  const away = cut.away.get(name);
  return (vertex: number): number => (away ? Math.max(0, 1 - away[vertex] / reach) : 0);
};

type FinishOf = Making['finish'];

const KNIT_SEAMS: Partial<Record<SeamName, Finish>> = {
  armhole: { deep: 0.9, pucker: 0.3 }, side: { deep: 0.6, pucker: 0.2 }, shoulder: { deep: 0.7, pucker: 0.12 }, under: { deep: 0.6, pucker: 0.2 },
};
/** Seams with a row or two of stitches beside them, on the side the cloth is folded to. */
const STITCHED_SEAMS: Partial<Record<SeamName, Finish>> = {
  armhole: { deep: 0.8, pucker: 0.3, rows: [0.03], fold: 0.25 }, side: { deep: 0.7, pucker: 0.25 }, shoulder: { deep: 0.6, pucker: 0.1, rows: [0.03], fold: 0.2 }, under: { deep: 0.6, pucker: 0.25 },
};
const TWIN: Finish = { band: 0.21, fold: 0.35, rows: [0.17, 0.2], pucker: 0.25 };

const STEEL = '#b4b8bd';
const COPPER = '#a8683c';
const both = (make: (side: 'left' | 'right', way: 1 | -1) => Trim[]): Trim[] => [...make('left', 1), ...make('right', -1)];

interface Upper {
  neck: Edge;
  /** How firmly its neckline is held up, and over how much cloth. */
  held?: number;
  strip?: StripId;
  hem: number;
  /** How far down the arm its sleeves go, or how the holes for the arms are cut. */
  sleeves: number | Edge;
  /** How far off the body it stands with a loose fit, and how much closer it is at the waist. */
  loose: number;
  /** Its sleeves are cut close below the elbow. */
  trimmed?: boolean;
  waisted?: number;
  /** Its hem and cuffs are drawn in to the body by a band so wide. */
  gathered?: number;
  halves?: Pattern['halves'];
  aside?: number;
  /** How far open its front is at the neck and the hem. */
  open?: readonly [top: number, low: number];
  /** It goes on below the hips, hanging free. */
  freeTo?: number;
  flare?: number;
  finish: FinishOf;
  trims?: readonly Trim[];
  shows?: Making['shows'];
  fine?: number;
}

/** Everything worn above the waist, and what goes on below it from there. */
const upper = ({ fit }: GarmentShape, fabric: FabricId, { neck, held = 0.9, strip, hem, sleeves, loose, trimmed = false, waisted = 0, gathered = 0, halves, aside, open, freeTo = hem < FREE_FROM + 0.2 ? Math.min(hem, FREE_FROM - 0.12) : undefined, flare = 0, finish, trims = [], shows = {}, fine = 0.13 }: Upper): Making => {
  const { thick, feel } = fabricNamed(fabric);
  const sleeved = typeof sleeves === 'number';
  const cuff = sleeved ? sleeves : 0.75;
  const long = sleeved && cuff > 3;
  const hangs = Math.min(1, 0.25 + fit * 1.6);
  const low = freeTo === undefined ? hem : FREE_FROM;
  const drawn = (y: number) => (gathered ? 1 - smooth(y, hem + gathered * 0.5, hem + gathered + 0.35) : 0);
  const waist = (y: number) => waisted * Math.exp(-(((y - 2.5) / 1.1) ** 2));
  const trunk: Loose = {
    ease: (y) => mix(0.01, loose, fit) * (1 - drawn(y)) * (1 - waist(y)) + flare * 0.9 * smooth(1.9 - y, 0, 2.5) + flare * 0.32 * Math.max(0, FREE_FROM - y),
    // Below the hips nothing draws cloth in again.
    falls: (y) => mix(mix(0.1, 1, hangs) * (1 - 0.75 * waist(y)), 1, smooth(0.9 - y, 0, 0.7)) * (1 - 0.8 * drawn(y)),
  };
  const edges: { name: EdgeName; at: Edge }[] = [{ name: 'hem', at: hemAt(low) }, { name: 'neck', at: neck }];
  if (sleeved) edges.push({ name: 'cuff', at: cuffAt(cuff) });
  // Without sleeves there is no cloth on the arms, wherever the hole for them ends.
  else edges.push({ name: 'cuff', at: ({ arm, down }) => (arm > 0.5 ? cuff - down : 1) }, { name: 'armhole', at: sleeves });
  if (open) edges.push({ name: 'front', at: openAt(open[0], open[1], hem) });
  return {
    pattern: { edges, fine, whole: true, ...(halves && !open ? { halves, aside } : {}), ...(freeTo === undefined ? {} : { freeTo }) },
    sits: (cut) => {
      const neckline = near(cut, 'neck', 0.65);
      const hole = near(cut, 'armhole', 0.4);
      const band = near(cut, 'hem', gathered || 1);
      const cuffs = near(cut, 'cuff', gathered || 1);
      const fronts = near(cut, 'front', 0.5);
      return {
        trunk,
        arms: {
          ease: (along) => mix(0.02, loose * 0.85, fit) * (long ? 1 - (trimmed ? 0.7 : 0.55) * smooth(along, trimmed ? 1.6 : 2.2, trimmed ? 3.4 : 4.2) : 1) * (gathered && long ? 1 - smooth(along, cuff - gathered - 0.25, cuff - gathered * 0.6) : 1),
          falls: (along) => mix(0.1, 1, hangs) * (long ? 1 - (trimmed ? 0.8 : 0.5) * smooth(along, trimmed ? 1.4 : 2.4, trimmed ? 3.2 : 4.4) : 1) * (gathered && long ? 1 - 0.85 * smooth(along, cuff - gathered - 0.2, cuff - gathered * 0.6) : 1),
        },
        legs: { ease: () => 0, falls: () => 0 },
        drop: 0,
        off: 0.03 + thick,
        feel,
        held: (vertex) => Math.min(held, 1.7 * neckline(vertex)) + (gathered ? 0.35 * Math.min(1, 2 * band(vertex)) + (long ? 0.35 * Math.min(1, 2 * cuffs(vertex)) : 0) : 0) + 0.4 * hole(vertex) + 0.12 * fronts(vertex),
        slack: (vertex) => (gathered ? 0.05 * (1 - Math.min(1, 2 * band(vertex))) : long ? 0.03 : 0),
        tight: () => 0,
        steps: 80,
        whole: true,
        folds: mix(0.05, 0.2, fit),
        ...(freeTo === undefined ? {} : { waves: { count: 9, deep: (y: number) => (0.03 + 0.42 * flare) * smooth(FREE_FROM - y, 0, 3) } }),
      };
    },
    finish,
    trims,
    ...(strip ? { strip } : {}),
    thick,
    shows: { neck: strip ? 0.35 : 0.85, hem: freeTo === undefined || freeTo > -0.6 ? 0.9 : 2.2, cuff: long ? 0.45 : 0.75, armhole: 0.6, front: 0.9, ...shows },
  };
};

const jerseyFinish: FinishOf = (name, _, rim) => (rim ? (name === 'neck' ? { band: 0.19, ribbed: true } : name === 'armhole' ? { band: 0.1, fold: 0.3, rows: [0.085] } : TWIN) : KNIT_SEAMS[name as SeamName] ?? {});
/** Ribbing so wide at the neck, and at the hem and cuffs. */
const ribbedFinish = (neck: number, band: number): FinishOf => (name, _, rim) => {
  if (!rim) return KNIT_SEAMS[name as SeamName] ?? {};
  return { band: name === 'neck' ? neck : name === 'collar' ? 4 : band, ribbed: true };
};
const top = (shape: GarmentShape, fabric: FabricId, more: Partial<Upper> = {}): Making => {
  const { length, sleeves, neck } = shape;
  return upper(shape, fabric, {
    neck: neckAt(mix(5.66, 4.5, neck), mix(5.9, 5.7, neck), mix(0.74, 1.15, neck), 4),
    hem: mix(2.6, -0.35, length), sleeves: mix(0.75, 4.55, sleeves), loose: 0.42, finish: jerseyFinish, ...more,
  });
};

const shirtFront = (every: number, from: number, to: number): Closing => ({ kind: 'buttons', from, to, every, off: 0.15, size: 0.055, colour: '#ece6da' });
const shirtMaking = (shape: GarmentShape, fabric: FabricId): Making => {
  const cuff = mix(1.3, 4.6, shape.sleeves);
  const hem = mix(1.6, -0.35, shape.length);
  const low = mix(5.5, 4.4, shape.neck);
  const closed = shirtFront(0.78, low - 0.42, hem + 0.35);
  return upper(shape, fabric, {
    neck: neckAt(low, 5.86, 0.72 + 0.16 * shape.neck, mix(2, 1.1, shape.neck)), held: 0.95, strip: 'shirt collar', hem, sleeves: cuff, loose: 0.42, waisted: 0.15, halves: 'front', aside: 0.15,
    ...(shape.open > 0.02 ? { open: [mix(0.1, 0.5, shape.open), mix(0.2, 1, shape.open)] as const } : {}),
    finish: (name, piece, rim) => {
      if (name === 'collar') return { band: 0.05, rows: [0.05], fold: 0.1, pucker: 0.1 };
      if (name === 'front') return { band: 0.3, fold: 0.45, rows: [0.03, 0.27], ...(piece.startsWith('left') ? { closed } : {}) };
      if (name === 'middle') return piece.startsWith('left') ? { band: 0.3, fold: 0.5, rows: [0.03, 0.27], deep: 0.8, closed } : { deep: 0.4 };
      if (name === 'cuff') return cuff > 3 ? { band: 0.6, fold: 0.6, rows: [0.03, 0.57], pucker: 0.15 } : { band: 0.22, fold: 0.4, rows: [0.2] };
      return rim ? { band: 0.09, fold: 0.3, rows: [0.075], pucker: 0.35 } : STITCHED_SEAMS[name as SeamName] ?? {};
    },
    trims: [
      { kind: 'pocket', on: 'left front', at: [0.98, 3.95], half: [0.52, 0.58], round: 0.03 },
      { kind: 'line', on: 'back', at: [0, 4.75], half: [1.72, 0.7], round: 0 },
    ],
    shows: { neck: 0.85 },
  });
};

const poloMaking = (shape: GarmentShape, fabric: FabricId): Making => {
  const plain = top(shape, fabric, {
    neck: neckAt(mix(5.5, 4.9, shape.neck), 5.86, 0.72, 1.9), strip: 'shirt collar', held: 0.95, sleeves: mix(1.2, 4.55, shape.sleeves),
    finish: (name, piece, rim) => (name === 'collar' ? { band: 4, ribbed: true } : name === 'neck' ? { deep: 0.3 } : name === 'cuff' ? { band: 0.16, ribbed: true } : jerseyFinish(name, piece, rim)),
    trims: [
      { kind: 'band', on: 'front', at: [0, 4.88], half: [0.15, 0.66], round: 0.01 },
      ...[5.36, 4.96, 4.56].map((y): Trim => ({ kind: 'button', on: 'front', at: [0, y], half: [0.05, 0.05], colour: '#ece6da' })),
    ],
    shows: { neck: 0.85 },
  });
  return plain;
};

const sweatMaking = (shape: GarmentShape, fabric: FabricId): Making => top(shape, fabric, {
  hem: mix(1.9, -0.1, shape.length), sleeves: mix(1.6, 4.7, shape.sleeves), loose: 0.5, gathered: 0.5, finish: ribbedFinish(0.22, 0.46),
});

const hoodieMaking = (shape: GarmentShape, fabric: FabricId): Making => top(shape, fabric, {
  neck: neckAt(mix(5.42, 4.9, shape.neck), 5.82, 0.86, 2), strip: 'hood', held: 0.95, hem: mix(1.9, -0.2, shape.length), sleeves: mix(1.6, 4.7, shape.sleeves), loose: 0.55, gathered: 0.5,
  finish: (name, piece, rim) => (name === 'collar' ? { band: 0.22, fold: 0.5, rows: [0.2], pucker: 0.2 } : name === 'neck' ? { deep: 0.6, rows: [0.05] } : ribbedFinish(0.22, 0.46)(name, piece, rim)),
  trims: [
    { kind: 'patch', on: 'front', at: [0, mix(2.7, 1.05, shape.length)], half: [1.12, 0.66], round: 0.3, strong: true },
    ...([1, -1] as const).map((way): Trim => ({ kind: 'rivet', on: 'front', at: [0.3 * way, mix(5.2, 4.7, shape.neck)], half: [0.05, 0.05], colour: STEEL, strong: true })),
  ],
  shows: { neck: 0.3 },
});

const jumperMaking = (shape: GarmentShape, fabric: FabricId): Making => top(shape, fabric, {
  hem: mix(2.1, -0.3, shape.length), sleeves: mix(1.6, 4.75, shape.sleeves), loose: 0.5, gathered: 0.3, finish: ribbedFinish(0.24, 0.42),
});

const rollNeckMaking = (shape: GarmentShape, fabric: FabricId): Making => top(shape, fabric, {
  neck: neckAt(6.02, 6.12, 5, 1), strip: 'roll neck', held: 0.95, hem: mix(2.1, -0.3, shape.length), sleeves: mix(1.6, 4.75, shape.sleeves), gathered: 0.2, finish: ribbedFinish(0.05, 0.4), shows: { neck: 0.2 },
});

const tankMaking = (shape: GarmentShape, fabric: FabricId): Making => top(shape, fabric, {
  neck: neckAt(mix(5.3, 4.1, shape.neck), mix(5.75, 5.0, shape.neck), mix(0.85, 1.12, shape.neck), 2.6), sleeves: holeAt(mix(1.7, 1.28, shape.sleeves), 3.6),
  finish: (name, piece, rim) => (rim && name === 'neck' ? { band: 0.1, fold: 0.3, rows: [0.085] } : jerseyFinish(name, piece, rim)),
});

const isKnit = (fabric: FabricId): boolean => ['jersey', 'rib', 'fleece', 'knit'].includes(fabric);

const dressMaking = (shape: GarmentShape, fabric: FabricId): Making => {
  const knit = isKnit(fabric);
  const finish: FinishOf = (name, piece, rim) => (knit ? jerseyFinish(name, piece, rim) : rim ? { band: name === 'hem' ? 0.24 : 0.1, fold: 0.35, rows: [name === 'hem' ? 0.22 : 0.085], pucker: 0.25 } : STITCHED_SEAMS[name as SeamName] ?? {});
  return top(shape, fabric, {
    neck: neckAt(mix(5.5, 4.1, shape.neck), mix(5.85, 5.2, shape.neck), mix(0.75, 1.15, shape.neck)),
    sleeves: shape.sleeves < 0.04 ? holeAt(1.6, 4.05) : mix(0.75, 4.55, shape.sleeves), loose: 0.32, waisted: mix(1.35, 0.1, shape.fit), freeTo: mix(-1.1, -7.2, shape.length), flare: shape.flare, finish,
    trims: [{ kind: 'line', on: 'front', at: [0, 2.5], half: [2.2, 0.5] }, { kind: 'line', on: 'back', at: [0, 2.5], half: [2.2, 0.5] }],
  });
};

/** What a jacket's cloth is sewn with. */
const jacketSeams = (rows: readonly number[]): FinishOf => (name, _, rim) => {
  if (rim) return name === 'neck' ? { deep: 0.4 } : { band: 0.2, fold: 0.5, rows, pucker: 0.15 };
  if (name === 'notch') return { deep: 0.8 };
  return { deep: 0.9, pucker: 0.2, ...(rows.length && (name === 'armhole' || name === 'shoulder') ? { rows: rows.map((_, at) => 0.03 + at * 0.06), fold: 0.3 } : {}) };
};
const openBy = (open: number, top_: number, low: number): Pick<Upper, 'open'> => (open > 0.02 ? { open: [mix(0.06, top_, open), mix(0.12, low, open)] } : {});

const denimJacketMaking = (shape: GarmentShape, fabric: FabricId): Making => {
  const hem = mix(1.9, 0.1, shape.length);
  const closed: Closing = { kind: 'buttons', from: 5.05, to: hem + 0.2, every: 0.85, off: 0.15, size: 0.085, colour: '#9a9088', metal: true };
  const seams = jacketSeams([0.03, 0.09]);
  return upper(shape, fabric, {
    neck: neckAt(5.35, 5.84, 0.84, 2.2), strip: 'jacket collar', hem, sleeves: mix(2.4, 4.7, shape.sleeves), loose: 0.5, trimmed: true, halves: 'front', aside: 0.15, ...openBy(shape.open, 0.55, 0.95),
    finish: (name, piece, rim) => {
      if (name === 'collar') return { band: 0.05, rows: [0.03, 0.09], fold: 0.2 };
      if (name === 'hem') return { band: 0.4, fold: 0.8, rows: [0.04, 0.36] };
      if (name === 'cuff') return { band: 0.5, fold: 0.7, rows: [0.04, 0.46], pucker: 0.2 };
      if (name === 'front' || name === 'middle') return piece.startsWith('left') ? { band: 0.32, fold: 0.6, rows: [0.03, 0.28], deep: 0.8, closed } : { band: 0.32, fold: 0.3, rows: [0.03, 0.28], deep: 0.5 };
      return seams(name, piece, rim);
    },
    trims: [
      ...both((side, way) => [
        { kind: 'line', on: `${side} front`, at: [1.2 * way, 4.42], half: [1.05, 0.7] },
        { kind: 'pocket', on: `${side} front`, at: [1.02 * way, 3.9], half: [0.52, 0.56], round: 0.04, strong: true },
        { kind: 'patch', on: `${side} front`, at: [1.02 * way, 4.32], half: [0.55, 0.17], round: 0.03, strong: true },
        { kind: 'button', on: `${side} front`, at: [1.02 * way, 4.25], half: [0.075, 0.075], colour: '#9a9088', strong: true },
        { kind: 'line', on: `${side} front`, at: [0.66 * way, 1.9], half: [1.5, 0.6], turn: Math.PI / 2 - 0.09 * way },
        { kind: 'line', on: `${side} front`, at: [1.42 * way, 1.9], half: [1.5, 0.6], turn: Math.PI / 2 + 0.1 * way },
      ] as Trim[]),
      { kind: 'line', on: 'back', at: [0, 4.4], half: [1.9, 0.7] },
      ...([1, -1] as const).map((way): Trim => ({ kind: 'line', on: 'back', at: [0.85 * way, 2.3], half: [2.05, 0.6], turn: Math.PI / 2 - 0.08 * way })),
    ],
  });
};

const bomberMaking = (shape: GarmentShape, fabric: FabricId): Making => {
  const hem = mix(1.9, 0.0, shape.length);
  const closed: Closing = { kind: 'zip', from: 5.6, to: hem + 0.02, size: 0.034, colour: STEEL, metal: true };
  const seams = jacketSeams([]);
  return upper(shape, fabric, {
    neck: neckAt(5.42, 5.84, 0.82, 2.2), strip: 'stand', hem, sleeves: mix(2.4, 4.7, shape.sleeves), loose: 0.62, gathered: 0.55, halves: 'front', ...openBy(shape.open, 0.5, 0.9),
    finish: (name, piece, rim) => (name === 'collar' ? { band: 4, ribbed: true } : name === 'hem' || name === 'cuff' ? { band: 0.52, ribbed: true } : name === 'front' || name === 'middle' ? { deep: 0.2, closed } : seams(name, piece, rim)),
    trims: [
      ...both((side, way) => [{ kind: 'opening', on: `${side} front`, at: [1.25 * way, 1.75], half: [0.62, 0.075], turn: way * 1.12 }] as Trim[]),
      { kind: 'zip', on: 'left sleeve', at: [0.35, 1.3], half: [0.1, 0.5], colour: STEEL, strong: true },
    ],
  });
};

const leatherJacketMaking = (shape: GarmentShape, fabric: FabricId): Making => {
  const hem = mix(1.9, 0.2, shape.length);
  const closed: Closing = { kind: 'zip', from: 5.6, to: hem + 0.05, size: 0.042, colour: STEEL, metal: true };
  const seams = jacketSeams([0.05]);
  return upper(shape, fabric, {
    neck: neckAt(5.4, 5.84, 0.82, 2.2), strip: 'stand', hem, sleeves: mix(2.4, 4.75, shape.sleeves), loose: 0.4, trimmed: true, waisted: 0.2, halves: 'front', ...openBy(shape.open, 0.55, 0.95),
    finish: (name, piece, rim) => (name === 'collar' ? { band: 0.05, rows: [0.05], fold: 0.3 } : name === 'front' || name === 'middle' ? { deep: 0.2, closed } : seams(name, piece, rim)),
    trims: [
      ...both((side, way) => [
        { kind: 'zip', on: `${side} front`, at: [1.35 * way, 1.55], half: [0.1, 0.62], turn: way * 0.42, colour: STEEL, strong: true },
        { kind: 'line', on: `${side} front`, at: [1.3 * way, 4.6], half: [1.05, 0.7] },
        { kind: 'zip', on: `${side} sleeve`, at: [-0.28, 4.25], half: [0.09, 0.5], colour: STEEL, strong: true },
        { kind: 'line', on: `${side} sleeve`, at: [0, 2.1], half: [1.2, 0.8] },
      ] as Trim[]),
      { kind: 'zip', on: 'left front', at: [1.05, 3.9], half: [0.1, 0.5], turn: Math.PI / 2, colour: STEEL, strong: true },
      { kind: 'line', on: 'back', at: [0, 4.6], half: [1.9, 0.7] },
      ...([1, -1] as const).map((way): Trim => ({ kind: 'line', on: 'back', at: [1.0 * way, 2.4], half: [2.1, 0.6], turn: Math.PI / 2 - 0.1 * way })),
    ],
  });
};

/** A flap over a pocket. */
const flap = (side: 'left' | 'right', way: 1 | -1, y: number): Trim => ({ kind: 'patch', on: `${side} front`, at: [1.3 * way, y], half: [0.68, 0.24], round: 0.06, turn: way * 0.06 });

const blazerMaking = (shape: GarmentShape, fabric: FabricId): Making => {
  const hem = mix(1.0, -0.38, shape.length);
  const low = mix(3.4, 2.1, shape.neck);
  const closed: Closing = { kind: 'buttons', from: low - 0.12, to: low - 1.2, every: 0.95, off: 0.15, size: 0.1, colour: '#54473a' };
  const seams = jacketSeams([]);
  return upper(shape, fabric, {
    neck: neckAt(low, 5.84, 0.84, 1.15), held: 0.95, strip: 'lapels', hem, sleeves: 4.65, loose: 0.36, trimmed: true, waisted: 0.35, halves: 'front', aside: 0.15, ...openBy(shape.open, 0.35, 1.1),
    finish: (name, piece, rim) => (name === 'collar' ? { band: 0.02, fold: 0.15 } : (name === 'front' || name === 'middle') ? { band: 0.02, fold: 0.1, deep: 0.9, ...(piece.startsWith('left') ? { closed } : {}) } : seams(name, piece, rim)),
    trims: [
      ...both((side, way) => [
        flap(side, way, 1.35),
        { kind: 'line', on: `${side} front`, at: [1.12 * way, 2.6], half: [1.15, 0.35], turn: Math.PI / 2 - way * 0.05 },
        ...[4.45, 4.27, 4.09].map((down): Trim => ({ kind: 'button', on: `${side} sleeve`, at: [-0.36, down], half: [0.055, 0.055], colour: '#1d1a18' })),
      ] as Trim[]),
      { kind: 'opening', on: 'left front', at: [1.05, 4.05], half: [0.46, 0.09], turn: -0.08 },
    ],
  });
};

const coatMaking = (shape: GarmentShape, fabric: FabricId): Making => {
  const closed: Closing = { kind: 'buttons', from: 3.5, to: -0.4, every: 1.2, off: 0.18, size: 0.13, colour: '#1d1a18' };
  const seams = jacketSeams([]);
  return upper(shape, fabric, {
    neck: neckAt(mix(4.6, 3.6, shape.neck), 5.84, 0.86, 1.2), held: 0.95, strip: 'lapels', hem: FREE_FROM, freeTo: mix(-1.2, -6.8, shape.length), sleeves: 4.75, loose: 0.5, waisted: 0.15, flare: 0.06 + 0.5 * shape.flare,
    halves: 'front', aside: 0.18, ...openBy(shape.open, 0.35, 0.95), fine: 0.15,
    finish: (name, piece, rim) => (name === 'collar' ? { band: 0.02, fold: 0.2 } : (name === 'front' || name === 'middle') ? { band: 0.02, fold: 0.15, deep: 1, ...(piece.startsWith('left') ? { closed } : {}) } : seams(name, piece, rim)),
    trims: [
      ...both((side, way) => [flap(side, way, 0.95)] as Trim[]),
      { kind: 'line', on: 'back', at: [0, 1.5], half: [9, 0.5], turn: Math.PI / 2 },
    ],
  });
};

const cardiganMaking = (shape: GarmentShape, fabric: FabricId): Making => {
  const hem = mix(1.9, -0.36, shape.length);
  const low = mix(5.0, 2.8, shape.neck);
  const closed: Closing = { kind: 'buttons', from: low - 0.12, to: hem + 0.2, every: 0.8, off: 0.15, size: 0.09, colour: '#4a3b2e' };
  return upper(shape, fabric, {
    neck: neckAt(low, 5.84, 0.86, 1.25), hem, sleeves: mix(2.2, 4.75, shape.sleeves), loose: 0.5, gathered: 0.2, halves: 'front', aside: 0.15, ...openBy(shape.open, 0.4, 0.9),
    finish: (name, piece, rim) => (name === 'front' || name === 'middle' ? { band: 0.3, ribbed: true, deep: 0.6, ...(piece.startsWith('left') ? { closed } : {}) } : ribbedFinish(0.3, 0.42)(name, piece, rim)),
  });
};

interface Lower {
  waist: number;
  hem: number;
  /** How far off the leg it stands from the hip to the knee, and from there to the foot. */
  wide: readonly [upper: number, lower: number];
  /** Its hem is drawn in by a band so wide. */
  gathered?: number;
  drop?: number;
  slack?: number;
  finish: FinishOf;
  trims?: readonly Trim[];
}

const trousers = ({ fit, flare }: GarmentShape, fabric: FabricId, { waist, hem, wide, gathered = 0, drop = 1, slack = 0.03, finish, trims = [] }: Lower): Making => {
  const { thick, feel } = fabricNamed(fabric);
  const drawn = (y: number) => (gathered ? 1 - smooth(y, hem + gathered * 0.5, hem + gathered + 0.4) : 0);
  const width = (y: number) => wide[0] * smooth(-y, -1, 1.2) + wide[1] * smooth(-y, 3.2, 7.4);
  return {
    pattern: { edges: [{ name: 'waist', at: waistAt(waist) }, { name: 'hem', at: ({ y }) => y - hem }], halves: 'all', fine: 0.15 },
    sits: (cut) => {
      const band = near(cut, 'waist', 0.7);
      const low = near(cut, 'hem', gathered || 1);
      return {
        trunk: { ease: (y) => mix(0.02, 0.12, fit) * smooth(-y, -1, 0.2), falls: () => mix(0.3, 0.85, fit) },
        legs: {
          ease: (y) => Math.max(0.01, width(y)) * (1 - drawn(y)),
          falls: (y) => mix(0.1, 0.97, Math.min(1, fit * 2 + (wide[0] < 0.03 ? 0 : 0.25))) * (1 - 0.35 * smooth(-y, 2, 6) * (1 - flare)) * (1 - 0.8 * drawn(y)),
        },
        arms: { ease: () => 0, falls: () => 0 },
        drop: mix(0.02, 0.5, fit) * drop,
        off: 0.03 + thick,
        feel,
        held: (vertex) => 0.5 * Math.min(1, 2 * band(vertex)) + (gathered ? 0.4 * Math.min(1, 2 * low(vertex)) : 0),
        slack: (vertex) => (slack ? 0.01 : 0) + slack * smooth(-cut.spots[vertex].y, 4.6, 7) * (gathered ? 1 - Math.min(1, 2 * low(vertex)) : 1),
        tight: () => 0,
        steps: 80,
        folds: wide[0] < 0.01 ? 0 : mix(0.05, 0.2, fit),
        overShoes: !gathered && wide[0] > 0,
      };
    },
    finish,
    trims,
    thick,
    shows: { waist: 0.35, hem: 0.6 },
  };
};

const legsOf = (shape: GarmentShape, hem = mix(-1.3, -7.3, shape.length)): Pick<Lower, 'hem' | 'wide'> => ({ hem, wide: [mix(0.02, 0.38, shape.fit), mix(-0.06, 0.5, shape.flare)] });

const jeansMaking = (shape: GarmentShape, fabric: FabricId): Making => trousers(shape, fabric, {
  waist: 1.35, ...legsOf(shape),
  finish: (name, piece, rim) => {
    if (rim) return name === 'waist' ? { band: 0.38, fold: 0.7, rows: [0.03, 0.35], pucker: 0.1 } : { band: 0.15, fold: 0.6, rows: [0.125], pucker: 0.7 };
    if (name === 'inside') return { deep: 0.6, pucker: 0.35, ...(piece.endsWith('back') ? { rows: [0.025, 0.085], fold: 0.3 } : {}) };
    if (name === 'middle') return { deep: 0.6, pucker: 0.25, ...(piece.startsWith('left') ? { rows: [0.025, 0.085], fold: 0.3 } : {}) };
    return { deep: 0.7, pucker: 0.4 };
  },
  trims: [
    ...both((side, way) => [
      { kind: 'pocket', on: `${side} back`, at: [0.92 * way, 0.12], half: [0.6, 0.66], round: 0.05, strong: true },
      { kind: 'scoop', on: `${side} front`, at: [1.75 * way, 0.93], half: [0.85, 0.62] },
      { kind: 'rivet', on: `${side} front`, at: [1.75 * way, 0.93], by: [-0.88 * way, 0.06], half: [0.045, 0.045], colour: COPPER, strong: true },
      { kind: 'band', on: `${side} front`, at: [0.8 * way, 1.0], half: [0.05, 0.27], round: 0.01, loop: true },
      { kind: 'band', on: `${side} back`, at: [1.05 * way, 1.2], half: [0.05, 0.27], round: 0.01, loop: true },
    ] as Trim[]),
    { kind: 'band', on: 'right back', at: [-0.6, 1.24], half: [0.22, 0.15], round: 0.02, colour: '#8a5a34', strong: true },
    { kind: 'stitched', on: 'left front', at: [0, 0.55], half: [0.34, 0.85], round: 0.32 },
    { kind: 'button', on: 'left front', at: [0.1, 0.98], half: [0.085, 0.085], colour: '#9a9088', strong: true },
  ],
});

const chinoFinish: FinishOf = (name, _, rim) => {
  if (rim) return name === 'waist' ? { band: 0.38, fold: 0.6, rows: [0.03], pucker: 0.1 } : { band: 0.3, fold: 0.4, rows: [], pucker: 0.15 };
  return { deep: name === 'side' ? 0.8 : 0.6, pucker: 0.2 };
};
const chinoTrims = (more: (side: 'left' | 'right', way: 1 | -1) => Trim[] = () => []): Trim[] => [
  ...both((side, way) => [
    { kind: 'opening', on: `${side} back`, at: [0.95 * way, 0.62], half: [0.55, 0.055] },
    { kind: 'button', on: `${side} back`, at: [0.95 * way, 0.46], half: [0.05, 0.05], colour: '#5b4a38' },
    { kind: 'line', on: `${side} front`, at: [1.62 * way, 0.45], half: [0.66, 0.9], turn: Math.PI / 2 + way * 0.42 },
    { kind: 'band', on: `${side} front`, at: [0.8 * way, 1.0], half: [0.045, 0.27], round: 0.01, loop: true },
    { kind: 'band', on: `${side} back`, at: [1.05 * way, 1.2], half: [0.045, 0.27], round: 0.01, loop: true },
    ...more(side, way),
  ] as Trim[]),
  { kind: 'stitched', on: 'left front', at: [0, 0.55], half: [0.3, 0.85], round: 0.28 },
  { kind: 'button', on: 'left front', at: [0.1, 0.98], half: [0.065, 0.065], colour: '#5b4a38' },
];
const chinosMaking = (shape: GarmentShape, fabric: FabricId): Making => trousers(shape, fabric, { waist: 1.4, ...legsOf(shape), finish: chinoFinish, trims: chinoTrims() });

const cargoMaking = (shape: GarmentShape, fabric: FabricId): Making => {
  const y = mix(-1.0, -2.6, smooth(shape.length, 0, 0.6));
  return trousers(shape, fabric, {
    waist: 1.35, ...legsOf(shape),
    finish: (name, piece, rim) => (rim ? { ...chinoFinish(name, piece, rim), rows: name === 'waist' ? [0.03, 0.35] : [0.2] } : { deep: 0.7, pucker: 0.3, rows: [0.03], fold: 0.25 }),
    trims: chinoTrims((side) => (['front', 'back'] as const).flatMap((face): Trim[] => [
      { kind: 'patch', on: `${side} ${face}`, over: 'side', at: [0, y], half: [0.68, 0.78], round: 0.04, strong: true },
      { kind: 'patch', on: `${side} ${face}`, over: 'side', at: [0, y + 0.72], half: [0.72, 0.22], round: 0.03 },
    ])),
  });
};

const joggersMaking = (shape: GarmentShape, fabric: FabricId): Making => trousers(shape, fabric, {
  waist: 1.4, ...legsOf(shape, mix(-1.6, -7.35, shape.length)), gathered: shape.length > 0.6 ? 0.5 : 0, slack: 0.05,
  finish: (name, _, rim) => (rim ? (name === 'waist' ? { band: 0.42, ribbed: true } : shape.length > 0.6 ? { band: 0.44, ribbed: true } : TWIN) : KNIT_SEAMS[name as SeamName] ?? { deep: 0.7, pucker: 0.25 }),
  trims: both((side, way) => [
    { kind: 'opening', on: `${side} front`, at: [1.72 * way, 0.35], half: [0.62, 0.05], turn: Math.PI / 2 + way * 0.25 },
    { kind: 'rivet', on: `${side} front`, at: [0.22 * way, 1.0], half: [0.045, 0.045], colour: STEEL, strong: true },
  ] as Trim[]),
});

const leggingsMaking = (shape: GarmentShape, fabric: FabricId): Making => trousers({ ...shape, fit: shape.fit * 0.3 }, fabric, {
  waist: 1.75, hem: mix(-1.3, -7.5, shape.length), wide: [0, 0], drop: 0, slack: 0,
  finish: (name, _, rim) => (rim ? (name === 'waist' ? { band: 0.62, fold: 0.25, rows: [0.58] } : { band: 0.16, fold: 0.2, rows: [0.13, 0.15] }) : { deep: 0.5, rows: [0.02], pucker: 0.05 }),
});

const skirtMaking = (shape: GarmentShape, fabric: FabricId, pleated = false): Making => {
  const { thick, feel } = fabricNamed(fabric);
  const { fit, length, flare } = shape;
  const to = mix(-0.9, -7.2, length);
  return {
    pattern: { edges: [{ name: 'waist', at: waistAt(1.75) }, { name: 'hem', at: hemAt(FREE_FROM) }], fine: 0.14, freeTo: to, whole: true },
    sits: (cut) => {
      const band = near(cut, 'waist', 0.7);
      return {
        trunk: {
          ease: (y) => mix(0.01, 0.2, fit) * smooth(-y, -1.3, 0) + flare * 0.42 * Math.max(0, 1.4 - y),
          falls: (y) => (y > 1.4 ? 0.3 : mix(0.55, 1, Math.min(1, flare * 2.5))),
        },
        legs: { ease: () => 0, falls: () => 0 },
        arms: { ease: () => 0, falls: () => 0 },
        drop: 0,
        off: 0.03 + thick,
        feel,
        held: (vertex) => 0.6 * Math.min(1, 2 * band(vertex)),
        slack: () => 0,
        tight: () => 0,
        steps: 80,
        whole: true,
        waves: { count: pleated ? 14 : 10, deep: (y) => (pleated ? 0.3 : 0.5) * flare * smooth(FREE_FROM - y, 0, 3.4) },
      };
    },
    finish: (name, _, rim) => (rim ? (name === 'waist' ? { band: 0.36, fold: 0.6, rows: [0.03, 0.33] } : { band: 0.22, fold: 0.35, rows: [0.2], pucker: 0.2 }) : { deep: 0.7, pucker: 0.2 }),
    trims: [],
    thick,
    ...(pleated ? { pleats: 30 } : {}),
    shows: { waist: 0.35, hem: 2.2 },
  };
};

const glovesMaking = (shape: GarmentShape, fabric: FabricId): Making => {
  const { thick } = fabricNamed(fabric);
  const knit = isKnit(fabric);
  const from = mix(4.62, 2.95, shape.length);
  return {
    pattern: { edges: [], fine: 0, own: gloves({ from, fingers: shape.sleeves }, 0.01 + Math.min(thick, 0.03) * 0.6) },
    finish: (name, _, rim) => {
      if (name === 'cuff') return knit ? { band: Math.min(0.55, 0.3 + shape.length), ribbed: true } : { band: 0.09, fold: 0.3, rows: [0.07], pucker: 0.2 };
      if (rim) return knit ? { band: 0.07, ribbed: true } : { band: 0.04, fold: 0.25, rows: [0.03] };
      return name === 'join' ? {} : knit ? { deep: 0.35 } : { deep: 0.7, rows: [0.022], fold: 0.2 };
    },
    // Three lines of raised stitching run up the back of a leather glove.
    trims: knit ? [] : both((side) => [-0.24, 0, 0.24].map((across): Trim => ({ kind: 'line', on: `${side} sleeve`, at: [across, 5.18], half: [0.2, 0.5], turn: Math.PI / 2 }))),
    thick: Math.min(thick, 0.03),
    weave: knit ? 0.5 : 0.36,
    shows: {},
  };
};

const beltMaking = (shape: GarmentShape, fabric: FabricId): Making => {
  const thick = Math.max(0.03, fabricNamed(fabric).thick);
  const half = mix(0.09, 0.34, shape.fit);
  return {
    pattern: { edges: [], fine: 0, own: strap(mix(0.95, 2.75, shape.length), half, 0.02 + thick) },
    finish: (_, __, rim) => (rim ? { band: 0.02, fold: 0.1, rows: [0.035], deep: 0.2 } : {}),
    // Its end goes on past the buckle, with holes in it.
    trims: [
      { kind: 'band', on: 'left front', at: [0.32, 0], half: [0.36, half + 0.05], round: 0.06 },
      ...[0.31, 0.42].map((across): Trim => ({ kind: 'button', on: 'left front', at: [across, 0], half: [0.016, 0.016], colour: '#0c0a09' })),
    ],
    thick,
    weave: 0.42,
    shows: {},
  };
};

/** What is wound round the neck lies so far off what is under it, besides how thick it is. */
const WOUND = 0.015;

const scarfMaking = (shape: GarmentShape, fabric: FabricId): Making => {
  const { thick } = fabricNamed(fabric);
  return {
    pattern: { edges: [], fine: 0, own: scarf({ loose: shape.fit, high: shape.neck, long: shape.length, fringe: shape.flare }, WOUND + thick / 2) },
    finish: (name, _, rim) => (rim && name === 'front' ? { band: 0.03, fold: 0.25 } : rim && name === 'hem' ? { band: 0.12, fold: 0.4, rows: [0.1] } : {}),
    trims: [], thick: Math.min(thick, 0.04), raw: 'cuff', round: 'over', band: WRAP_VERTICES, shows: {},
  };
};

const snoodMaking = (shape: GarmentShape, fabric: FabricId): Making => {
  const { thick } = fabricNamed(fabric);
  return {
    pattern: { edges: [], fine: 0, own: snood({ loose: shape.fit, high: shape.neck }, WOUND + thick / 2) },
    finish: () => ({}), trims: [], thick: Math.min(thick, 0.04), weave: isKnit(fabric) ? 0.7 : 1, round: 'over', band: WRAP_VERTICES, shows: {},
  };
};

/** How high the knot of a tie is: up at the collar, or pulled down from it. */
const knotAt = ({ neck }: GarmentShape): number => mix(5.42, 4.85, neck);

const tieMaking = (shape: GarmentShape, fabric: FabricId): Making => ({
  pattern: { edges: [], fine: 0, own: tie(mix(0.42, 1, shape.fit), knotAt(shape), mix(3.2, 0.7, shape.length), 0.02) },
  finish: () => ({}), trims: [], thick: Math.max(0.02, fabricNamed(fabric).thick), raw: 'cuff', round: 'under', band: BAND_VERTICES, shows: {},
});

const bowTieMaking = (shape: GarmentShape, fabric: FabricId): Making => ({
  pattern: { edges: [], fine: 0, own: bowTie(mix(0.85, 1.5, shape.fit), mix(0.3, 0.75, shape.flare), knotAt(shape), 0.02) },
  finish: () => ({}), trims: [], thick: Math.max(0.02, fabricNamed(fabric).thick), raw: 'cuff', round: 'under', band: BAND_VERTICES, shows: {},
});

/** What a garment is made of and how it is coloured, unless it is chosen otherwise. */
export interface GarmentLook {
  fabric: FabricId;
  colour: string;
  pattern?: ClothPattern;
  second?: string;
  size?: number;
  /** The colour of its stitching, where that stands out. */
  thread?: string;
  washed?: number;
  creased?: number;
  /** What its buckle is made of, if it has one. */
  metal?: FinishId;
}

export interface TailoredGarment {
  id: string;
  label: string;
  slot: TailoredSlot;
  shape: GarmentShape;
  /** Which of its measures can be changed. */
  sliders: readonly ShapeKey[];
  look: GarmentLook;
  making: (shape: GarmentShape, fabric: FabricId) => Making;
}

const STILL: GarmentShape = { fit: 0.3, length: 0.6, sleeves: 0.3, neck: 0.12, flare: 0, open: 0 };
const TOP: readonly ShapeKey[] = ['fit', 'length', 'sleeves', 'neck'];
const OVER: readonly ShapeKey[] = ['fit', 'length', 'sleeves', 'open'];
const LEGS: readonly ShapeKey[] = ['fit', 'length', 'flare'];
const garment = (id: string, label: string, slot: TailoredSlot, making: TailoredGarment['making'], sliders: readonly ShapeKey[], look: GarmentLook, shape: Partial<GarmentShape> = {}): TailoredGarment =>
  ({ id, label, slot, making, sliders, look, shape: { ...STILL, ...shape } });

export const TAILORED: readonly TailoredGarment[] = [
  garment('tee', 'T-shirt', 'top', top, TOP, { fabric: 'jersey', colour: '#d9d6cf' }),
  garment('long-sleeve', 'Long-sleeved top', 'top', top, TOP, { fabric: 'jersey', colour: '#39424e' }, { sleeves: 1, fit: 0.22 }),
  garment('tank', 'Vest top', 'top', tankMaking, TOP, { fabric: 'jersey', colour: '#e8e5de' }, { fit: 0.14, neck: 0.3, sleeves: 0.4 }),
  garment('polo', 'Polo shirt', 'top', poloMaking, TOP, { fabric: 'jersey', colour: '#2f4a3c' }),
  garment('shirt', 'Shirt', 'top', shirtMaking, [...TOP, 'open'], { fabric: 'cotton', colour: '#a9bdd3', creased: 0.25 }, { sleeves: 1, length: 0.85 }),
  garment('sweatshirt', 'Sweatshirt', 'top', sweatMaking, TOP, { fabric: 'fleece', colour: '#8b8f94' }, { fit: 0.4, sleeves: 1, length: 0.8 }),
  garment('hoodie', 'Hoodie', 'top', hoodieMaking, TOP, { fabric: 'fleece', colour: '#4b5a6b' }, { fit: 0.42, sleeves: 1, length: 0.85 }),
  garment('jumper', 'Jumper', 'top', jumperMaking, TOP, { fabric: 'knit', colour: '#8c3f33' }, { fit: 0.38, sleeves: 1, length: 0.75 }),
  garment('roll-neck', 'Roll-neck', 'top', rollNeckMaking, ['fit', 'length', 'sleeves'], { fabric: 'rib', colour: '#1f2124' }, { fit: 0.1, sleeves: 1, length: 0.8 }),
  garment('dress', 'Dress', 'top', dressMaking, ['fit', 'length', 'sleeves', 'neck', 'flare'], { fabric: 'cotton', colour: '#3d5f55' }, { fit: 0.15, length: 0.42, sleeves: 0.2, neck: 0.3, flare: 0.45 }),
  garment('jeans', 'Jeans', 'bottom', jeansMaking, LEGS, { fabric: 'denim', colour: '#33496b', thread: '#c08a4a', washed: 0.45, creased: 0.35 }, { length: 1, flare: 0.35, fit: 0.42 }),
  garment('chinos', 'Chinos', 'bottom', chinosMaking, LEGS, { fabric: 'twill', colour: '#a68d68', creased: 0.25 }, { length: 1, flare: 0.25, fit: 0.32 }),
  garment('cargo', 'Cargo trousers', 'bottom', cargoMaking, LEGS, { fabric: 'twill', colour: '#565a42', creased: 0.35 }, { length: 1, flare: 0.4, fit: 0.55 }),
  garment('joggers', 'Joggers', 'bottom', joggersMaking, LEGS, { fabric: 'fleece', colour: '#55585d' }, { length: 1, flare: 0.3, fit: 0.42 }),
  garment('shorts', 'Shorts', 'bottom', chinosMaking, LEGS, { fabric: 'twill', colour: '#7c8794', creased: 0.2 }, { length: 0.34, flare: 0.3, fit: 0.42 }),
  garment('leggings', 'Leggings', 'bottom', leggingsMaking, ['fit', 'length'], { fabric: 'jersey', colour: '#232428', creased: 0 }, { length: 1, fit: 0 }),
  garment('skirt', 'Skirt', 'bottom', skirtMaking, LEGS, { fabric: 'cotton', colour: '#5a3f4d' }, { length: 0.4, flare: 0.4, fit: 0.1 }),
  garment('pleated-skirt', 'Pleated skirt', 'bottom', (shape, fabric) => skirtMaking(shape, fabric, true), LEGS, { fabric: 'twill', colour: '#2e3a52' }, { length: 0.3, flare: 0.4, fit: 0.1 }),
  garment('denim-jacket', 'Denim jacket', 'over', denimJacketMaking, OVER, { fabric: 'denim', colour: '#41597c', thread: '#c08a4a', washed: 0.5, creased: 0.3 }, { fit: 0.35, sleeves: 1, open: 0.45 }),
  garment('bomber', 'Bomber jacket', 'over', bomberMaking, OVER, { fabric: 'nylon', colour: '#3d4433', creased: 0.1 }, { fit: 0.42, sleeves: 1, open: 0.45, length: 0.75 }),
  garment('leather-jacket', 'Leather jacket', 'over', leatherJacketMaking, OVER, { fabric: 'leather', colour: '#1d1b1a', creased: 0.35 }, { fit: 0.3, sleeves: 1, open: 0.5 }),
  garment('blazer', 'Blazer', 'over', blazerMaking, ['fit', 'length', 'neck', 'open'], { fabric: 'wool', colour: '#2b3140', creased: 0 }, { fit: 0.25, length: 0.85, neck: 0.5 }),
  garment('coat', 'Coat', 'over', coatMaking, ['fit', 'length', 'neck', 'flare', 'open'], { fabric: 'wool', colour: '#8a6f4f', creased: 0 }, { fit: 0.3, length: 0.5, neck: 0.4, flare: 0.1 }),
  garment('cardigan', 'Cardigan', 'over', cardiganMaking, [...OVER, 'neck'], { fabric: 'knit', colour: '#6d6a5e' }, { fit: 0.35, sleeves: 1, open: 0.4, length: 0.85, neck: 0.5 }),
  garment('gloves', 'Leather gloves', 'hands', glovesMaking, ['length', 'sleeves'], { fabric: 'leather', colour: '#2a211c', creased: 0.35 }, { length: 0.08, sleeves: 1 }),
  garment('knit-gloves', 'Knitted gloves', 'hands', glovesMaking, ['length', 'sleeves'], { fabric: 'knit', colour: '#4d5560', creased: 0.05 }, { length: 0.18, sleeves: 1 }),
  garment('fingerless-gloves', 'Fingerless gloves', 'hands', glovesMaking, ['length', 'sleeves'], { fabric: 'leather', colour: '#1f1d1c', creased: 0.35 }, { length: 0.05, sleeves: 0.1 }),
  garment('long-gloves', 'Long gloves', 'hands', glovesMaking, ['length', 'sleeves'], { fabric: 'satin', colour: '#1c1a20', creased: 0.2 }, { length: 0.95, sleeves: 1 }),
  garment('belt', 'Belt', 'waist', beltMaking, ['length', 'fit'], { fabric: 'leather', colour: '#3b2a1e', creased: 0.1, metal: 'steel' }, { length: 0.13, fit: 0.3 }),
  garment('scarf', 'Scarf', 'neck', scarfMaking, ['length', 'fit', 'neck', 'flare'], { fabric: 'wool', colour: '#7a3b34', creased: 0.1 }, { length: 0.5, fit: 0.35, neck: 0.5, flare: 0.5 }),
  garment('snood', 'Snood', 'neck', snoodMaking, ['fit', 'neck'], { fabric: 'knit', colour: '#6d6f72', creased: 0 }, { fit: 0.5, neck: 0.5 }),
  garment('tie', 'Tie', 'neck', tieMaking, ['length', 'fit', 'neck'], { fabric: 'satin', colour: '#26324d', pattern: 'stripes', second: '#8f9bb3', creased: 0 }, { length: 0.75, fit: 0.55, neck: 0 }),
  garment('bow-tie', 'Bow tie', 'neck', bowTieMaking, ['fit', 'flare', 'neck'], { fabric: 'satin', colour: '#17181b', creased: 0 }, { fit: 0.4, flare: 0.45, neck: 0 }),
];

export const tailoredNamed = (id: string): TailoredGarment | undefined => TAILORED.find((one) => one.id === id);
