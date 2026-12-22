import { GEM_COLOURS, GEM_CUTS, type GemCut } from './teeth';
import type { Vector } from './vectors';

/**
 * PIERCINGS
 *
 * Where a character can be pierced, what can be worn there, and how a recipe keeps it. Each place is given on the body
 * as the kit has it (its decimetres, on the character's left), so it stays where it is on the skin whatever shape the
 * body takes: piercedSkin.ts finds it on a shaped body and jewellery.ts makes what is worn in it.
 */

export type JewelId = 'empty' | 'ball' | 'gem' | 'spike' | 'hoop' | 'bead' | 'horseshoe' | 'drop' | 'cross' | 'plug' | 'tunnel';

export const JEWELS: readonly { id: JewelId; label: string; hint: string }[] = [
  { id: 'ball', label: 'Ball', hint: 'A stud with a ball' },
  { id: 'gem', label: 'Stone', hint: 'A stud with a stone set in metal' },
  { id: 'spike', label: 'Spike', hint: 'A stud with a spike' },
  { id: 'hoop', label: 'Ring', hint: 'A plain ring' },
  { id: 'bead', label: 'Bead ring', hint: 'A ring closed by a bead' },
  { id: 'horseshoe', label: 'Horseshoe', hint: 'An open ring with a ball at each end' },
  { id: 'drop', label: 'Drop', hint: 'A stone hanging on a chain' },
  { id: 'cross', label: 'Cross', hint: 'A cross hanging on a chain' },
  { id: 'plug', label: 'Plug', hint: 'A closed plug in a stretched hole' },
  { id: 'tunnel', label: 'Tunnel', hint: 'An open tunnel in a stretched hole' },
  { id: 'empty', label: 'Empty hole', hint: 'Nothing worn: only the hole shows' },
];

/** What jewellery is made of. Colours are as #rrggbb; `metal` is how much of it mirrors as metal does. */
export const FINISHES = [
  { id: 'gold', hex: '#fbcb70', metal: 0.88, rough: 0.2, label: 'Gold' },
  { id: 'steel', hex: '#dfe1e4', metal: 0.8, rough: 0.19, label: 'Steel' },
  { id: 'rose', hex: '#f4b59b', metal: 0.84, rough: 0.2, label: 'Rose gold' },
  { id: 'black', hex: '#414249', metal: 0.7, rough: 0.24, label: 'Black steel' },
  { id: 'blue', hex: '#4d83e2', metal: 0.8, rough: 0.2, label: 'Blue titanium' },
  { id: 'violet', hex: '#9d69de', metal: 0.8, rough: 0.2, label: 'Violet titanium' },
  { id: 'green', hex: '#5cc090', metal: 0.8, rough: 0.2, label: 'Green titanium' },
  { id: 'pearl', hex: '#f4ebe4', metal: 0, rough: 0.16, label: 'Pearl' },
] as const;
export type FinishId = typeof FINISHES[number]['id'];

/** The cuts a piercing's stone can have: those of teeth, but for the one that covers a whole tooth. */
export type StoneCut = Exclude<GemCut, 'studded'>;
export const STONE_CUTS = GEM_CUTS.filter((entry): entry is Extract<typeof entry, { id: StoneCut }> => entry.id !== 'studded');

/** The amounts of one piercing, each 0 to 1. */
export const PIERCING_AMOUNTS = ['size', 'thick', 'fresh'] as const;
export type PiercingAmount = typeof PIERCING_AMOUNTS[number];

export interface Piercing extends Record<PiercingAmount, number> {
  jewel: JewelId;
  finish: FinishId;
  cut: StoneCut;
  /** The stone's colour, as #rrggbb. */
  stone: string;
}

/** The part of the body a place is on, as the view shows it. */
export type PiercingRegion = 'ear' | 'nose' | 'brow' | 'mouth' | 'tongue' | 'navel' | 'collar';

export interface PiercingSite {
  id: string;
  label: string;
  region: PiercingRegion;
  /** There is one on each side. */
  paired: boolean;
  /** Where the skin is pierced. */
  place: Vector;
  /** Where it comes out again, if that is not straight in from there. */
  other?: Vector;
  /** Which way it goes in, if not straight. */
  into?: Vector;
  /** The way from the hole to the nearest edge of the skin, which a ring goes round. */
  edge: Vector;
  /** How far to either side of that a ring may settle to where the way round is shortest (degrees; as far as it likes unless said). */
  settles?: number;
  /** A ring here goes round the whole edge of the ear, and is as large as that takes. */
  wide?: boolean;
  /** How far off the edge a ring here goes round is (decimetres), where that is not simply where the skin ends that way. */
  round?: number;
  /** Whether what is worn is one straight bar that shows between its two ends, and goes through the skin at each of them. */
  bare?: boolean;
  /** Skin and jewellery here are finer or coarser than elsewhere: what sizes are multiplied by. */
  scale: number;
  /** Everything that can be worn here, the usual first. */
  jewels: readonly JewelId[];
}

const STUDS: readonly JewelId[] = ['ball', 'gem', 'spike'];
const RINGS: readonly JewelId[] = ['hoop', 'bead', 'horseshoe'];
const LOBE: readonly JewelId[] = [...STUDS, ...RINGS, 'drop', 'cross', 'plug', 'tunnel', 'empty'];
const ANY: readonly JewelId[] = [...STUDS, ...RINGS, 'empty'];
const RINGS_FIRST: readonly JewelId[] = [...RINGS, ...STUDS, 'empty'];
const ENDS: readonly JewelId[] = [...STUDS, 'empty'];

const DOWN: Vector = [0, -1, 0];

export const PIERCING_SITES: readonly PiercingSite[] = [
  { id: 'lobe', label: 'Lobe', region: 'ear', paired: true, place: [0.739, 6.908, 0.548], into: [-0.45, -0.3, -0.84], edge: DOWN, settles: 10, scale: 1, jewels: LOBE },
  { id: 'lobe2', label: 'Second lobe', region: 'ear', paired: true, place: [0.756, 6.94, 0.506], into: [-0.6, -0.2, -0.77], edge: [0, -1, -0.4], scale: 0.85, jewels: ANY },
  { id: 'lobe3', label: 'Third lobe', region: 'ear', paired: true, place: [0.768, 6.98, 0.474], into: [-0.66, -0.12, -0.74], edge: [0, -0.6, -0.8], scale: 0.75, jewels: ANY },
  { id: 'helix', label: 'Lower helix', region: 'ear', paired: true, place: [0.813, 7.07, 0.404], into: [-0.5, 0.05, -0.86], edge: [0.1, -0.1, -1], scale: 0.8, jewels: RINGS_FIRST },
  { id: 'helix2', label: 'Middle helix', region: 'ear', paired: true, place: [0.836, 7.165, 0.398], into: [-0.5, 0, -0.86], edge: [0.1, 0.15, -1], scale: 0.8, jewels: RINGS_FIRST },
  { id: 'helix3', label: 'Upper helix', region: 'ear', paired: true, place: [0.85, 7.245, 0.417], into: [-0.45, 0.15, -0.88], edge: [0.1, 0.35, -0.93], scale: 0.8, jewels: RINGS_FIRST },
  { id: 'forward', label: 'Forward helix', region: 'ear', paired: true, place: [0.785, 7.288, 0.572], edge: [0.2, 0.5, 0.85], scale: 0.7, jewels: ANY },
  { id: 'industrial', label: 'Industrial', region: 'ear', paired: true, place: [0.78, 7.326, 0.565], other: [0.865, 7.22, 0.361], edge: [1, 0, 0], bare: true, scale: 1, jewels: ENDS },
  { id: 'rook', label: 'Rook', region: 'ear', paired: true, place: [0.785, 7.172, 0.483], other: [0.812, 7.215, 0.462], edge: [1, 0, 0.2], scale: 0.8, jewels: ANY },
  { id: 'daith', label: 'Daith', region: 'ear', paired: true, place: [0.742, 7.128, 0.554], edge: [0.3, -1, -0.5], round: 0.045, scale: 0.85, jewels: RINGS_FIRST },
  { id: 'tragus', label: 'Tragus', region: 'ear', paired: true, place: [0.744, 7.054, 0.592], edge: [0.3, 0, -1], scale: 0.8, jewels: ANY },
  { id: 'conch', label: 'Conch', region: 'ear', paired: true, place: [0.752, 7.066, 0.474], into: [-0.7, 0, -0.7], edge: [0.9, 0.15, -0.4], settles: 0, wide: true, scale: 0.95, jewels: ANY },

  { id: 'nostril', label: 'Nostril', region: 'nose', paired: true, place: [0.157, 6.93, 1.546], edge: [0, -1, 0.15], scale: 0.7, jewels: ['gem', 'ball', ...RINGS, 'spike', 'empty'] },
  { id: 'nostril2', label: 'High nostril', region: 'nose', paired: true, place: [0.14, 6.985, 1.54], edge: DOWN, scale: 0.6, jewels: ['gem', 'ball', 'spike', 'empty'] },
  { id: 'septum', label: 'Septum', region: 'nose', paired: false, place: [0.03, 6.868, 1.6], into: [-1, 0, 0], edge: [0, -1, 0.35], scale: 1, jewels: ['horseshoe', 'hoop', 'bead'] },
  { id: 'bridge', label: 'Bridge', region: 'brow', paired: false, place: [0.075, 7.3, 1.47], other: [-0.075, 7.3, 1.47], edge: [0, 0, 1], scale: 1, jewels: ENDS },

  { id: 'brow', label: 'Eyebrow', region: 'brow', paired: true, place: [0.443, 7.462, 1.358], other: [0.47, 7.373, 1.335], edge: [0.35, 0, 1], scale: 1, jewels: ANY },
  { id: 'cheekbone', label: 'Cheekbone', region: 'brow', paired: true, place: [0.43, 7.1, 1.33], edge: [0, 0, 1], scale: 0.9, jewels: ['gem', 'ball', 'spike', 'empty'] },

  { id: 'philtrum', label: 'Above the lip', region: 'mouth', paired: false, place: [0, 6.758, 1.567], edge: DOWN, scale: 0.95, jewels: ENDS },
  { id: 'beauty', label: 'Beauty spot', region: 'mouth', paired: true, place: [0.125, 6.742, 1.543], edge: DOWN, scale: 0.8, jewels: ['gem', 'ball', 'spike', 'empty'] },
  { id: 'labret', label: 'Below the lip', region: 'mouth', paired: false, place: [0, 6.487, 1.517], edge: [0, 1, 0.1], scale: 1.05, jewels: ANY },
  { id: 'labret2', label: 'Lower lip, side', region: 'mouth', paired: true, place: [0.125, 6.512, 1.512], edge: [0, 1, 0.05], scale: 0.9, jewels: ANY },
  { id: 'vertical', label: 'Through the lip', region: 'mouth', paired: false, place: [0, 6.478, 1.516], other: [0, 6.553, 1.562], edge: [0, 0, 1], scale: 0.9, jewels: ENDS },
  { id: 'cheek', label: 'Cheek', region: 'mouth', paired: true, place: [0.4, 6.68, 1.32], edge: [0, 0, 1], scale: 1, jewels: ENDS },
  { id: 'tongue', label: 'Tongue', region: 'tongue', paired: false, place: [0, 6.6, 1.2], edge: [0, 0, 1], scale: 1.15, jewels: STUDS },

  { id: 'collar', label: 'Collarbone', region: 'collar', paired: true, place: [0.47, 5.33, 0.93], edge: [0, 0, 1], scale: 1.1, jewels: ['gem', 'ball', 'spike', 'empty'] },
  { id: 'navel', label: 'Navel', region: 'navel', paired: false, place: [0, 1.9, 1.385], other: [0, 1.82, 1.37], edge: [0, 0, 1], scale: 1.35, jewels: ['gem', 'ball', 'spike', 'hoop', 'bead', 'empty'] },
];

/** One place on one character: a site, and the side it is on where there are two. */
export type PiercingId = string;

export interface PiercingSpot { id: PiercingId; site: PiercingSite; side: 1 | -1; label: string }

/** Every place there is, each side's its own. */
export const PIERCING_SPOTS: readonly PiercingSpot[] = PIERCING_SITES.flatMap((site): PiercingSpot[] => (site.paired
  ? [{ id: `${site.id}-l`, site, side: 1, label: `Left ${site.label.toLowerCase()}` }, { id: `${site.id}-r`, site, side: -1, label: `Right ${site.label.toLowerCase()}` }]
  : [{ id: site.id, site, side: 1, label: site.label }]));

/** The parts of the body the places are shown by, and the places on each. */
export type PiercingArea = 'ears' | 'face' | 'body';
export const areaOf = (region: PiercingRegion): PiercingArea => (region === 'ear' ? 'ears' : region === 'navel' || region === 'collar' ? 'body' : 'face');
export const PIERCING_AREAS: readonly { id: PiercingArea; label: string; hint: string; spots: readonly PiercingSpot[] }[] = ([
  { id: 'ears', label: 'Ears', hint: 'Lobes, rims and the hollow of each ear' },
  { id: 'face', label: 'Face', hint: 'Nose, brows, lips, cheeks and tongue' },
  { id: 'body', label: 'Body', hint: 'Collarbones and navel' },
] as const).map((area) => ({ ...area, spots: PIERCING_SPOTS.filter(({ site }) => areaOf(site.region) === area.id) }));

const BY_ID: ReadonlyMap<PiercingId, PiercingSpot> = new Map(PIERCING_SPOTS.map((spot) => [spot.id, spot]));
export const spotOf = (id: PiercingId): PiercingSpot | null => BY_ID.get(id) ?? null;

/** The same place on the other side, if there is one. */
export const twinOf = (id: PiercingId): PiercingId | null => (id.endsWith('-l') ? `${id.slice(0, -1)}r` : id.endsWith('-r') ? `${id.slice(0, -1)}l` : null);

export type Piercings = Readonly<Record<PiercingId, Piercing>>;

export const NO_PIERCINGS: Piercings = {};

export const usualPiercing = (site: PiercingSite): Piercing => ({
  jewel: site.jewels[0], finish: 'steel', cut: 'round', stone: GEM_COLOURS[0].hex, size: 0.35, thick: 0.35, fresh: 0,
});

/** The piercings with some places changed, those not pierced yet pierced first; with null, those places are not pierced. Nothing is put where it cannot be worn. */
export const withPiercing = (worn: Piercings, ids: Iterable<PiercingId>, change: Partial<Piercing> | null): Piercings => {
  const next: Record<PiercingId, Piercing> = { ...worn };
  for (const id of ids) {
    const spot = spotOf(id);
    if (!spot) continue;
    if (!change) {
      delete next[id];
      continue;
    }
    const made = { ...(next[id] ?? usualPiercing(spot.site)), ...change };
    if (spot.site.jewels.includes(made.jewel)) next[id] = made;
  }
  return next;
};

/** How large what is worn is, in millimetres: how thick its wire or post, how far its end or its plug reaches from the middle, how wide the hole is and how much skin round the hole it sits on, in front and behind (radii all). */
export interface PiercingSizes { wire: number; end: number; hole: number; foot: number; behind: number }

/** The flat back of a stud. */
const STUD_BACK = 1.7;

export const sizesOf = ({ scale }: PiercingSite, { jewel, size, thick, fresh }: Piercing): PiercingSizes => {
  const wire = (0.34 + 0.8 * thick) * Math.sqrt(scale);
  // One with nothing in it draws together.
  const hole = jewel === 'empty' ? (0.32 + 0.62 * thick) * Math.sqrt(scale) + 0.1 * fresh : wire + 0.03 + 0.1 * fresh;
  if (jewel === 'plug' || jewel === 'tunnel') {
    const end = (2 + 4 * size) * scale;
    return { wire, end, hole: end * 0.94, foot: end + 0.7, behind: end + 0.7 };
  }
  if (jewel === 'ball' || jewel === 'gem' || jewel === 'spike') {
    const end = (jewel === 'ball' ? 1.15 + 1.9 * size : jewel === 'gem' ? 1.15 + 2.5 * size : 1.1 + 1.3 * size) * scale;
    return { wire, end, hole, foot: end * (jewel === 'gem' ? 1.25 : 0.95), behind: STUD_BACK * Math.sqrt(scale) };
  }
  if (jewel === 'empty') return { wire, end: 0, hole, foot: 0, behind: 0 };
  return { wire, end: (1 + 1.9 * size) * scale, hole, foot: wire * 1.4, behind: wire * 1.4 };
};

/** Whether what is worn has a stone, whose cut and colour then count. */
export const hasStone = (jewel: JewelId): boolean => jewel === 'gem' || jewel === 'drop';

const recordOf = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
const HEX = /^#[0-9a-f]{6}$/i;

/** Piercings as they can be made, from what was stored: amounts clamped, unknown places and jewellery dropped. */
export const readPiercings = (stored: unknown): Piercings => {
  const source = recordOf(stored);
  const read: Record<PiercingId, Piercing> = {};
  for (const { id, site } of PIERCING_SPOTS) {
    if (!source[id]) continue;
    const { jewel, finish, cut, stone, ...rest } = recordOf(source[id]);
    const usual = usualPiercing(site);
    read[id] = {
      jewel: site.jewels.find((entry) => entry === jewel) ?? usual.jewel,
      finish: FINISHES.find((entry) => entry.id === finish)?.id ?? usual.finish,
      cut: STONE_CUTS.find((entry) => entry.id === cut)?.id ?? usual.cut,
      stone: typeof stone === 'string' && HEX.test(stone) ? stone.toLowerCase() : usual.stone,
      ...Object.fromEntries(PIERCING_AMOUNTS.map((key) => {
        const value = rest[key];
        return [key, typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : usual[key]];
      })) as Record<PiercingAmount, number>,
    };
  }
  return read;
};

/** One piercing in a word or two, by all that shows of it. */
const piercingKey = ({ jewel, finish, cut, stone, size, thick, fresh }: Piercing): string => (
  jewel === 'empty' ? `empty ${thick} ${fresh}` : [jewel, finish, ...(hasStone(jewel) ? [cut, stone] : []), size, thick, fresh].join(' '));

/** The places two sets of piercings differ in, by name. */
export const changedPiercings = (a: Piercings, b: Piercings): string[] => (a === b ? [] : PIERCING_SPOTS
  .filter(({ id }) => (a[id] ? piercingKey(a[id]) : '') !== (b[id] ? piercingKey(b[id]) : ''))
  .map(({ id }) => `piercing ${id}`));

type SetPart = readonly [ids: string, change: Partial<Piercing>];
/** Whole looks to start from: which places, and what in them. */
const SETS: readonly { id: string; label: string; hint: string; parts: readonly SetPart[] }[] = [
  { id: 'lobes', label: 'Simple studs', hint: 'A small ball in each lobe', parts: [['lobe-l lobe-r', { jewel: 'ball', finish: 'gold', size: 0.3 }]] },
  { id: 'hoops', label: 'Gold hoops', hint: 'A large ring in each lobe', parts: [['lobe-l lobe-r', { jewel: 'hoop', finish: 'gold', size: 0.8, thick: 0.6 }]] },
  { id: 'diamonds', label: 'Diamonds', hint: 'A stone in each lobe and one in the nose', parts: [['lobe-l lobe-r', { jewel: 'gem', finish: 'steel', size: 0.6 }], ['nostril-l', { jewel: 'gem', finish: 'steel', size: 0.2 }]] },
  {
    id: 'curated', label: 'Curated ears', hint: 'Small gold pieces all the way up', parts: [
      ['lobe-l lobe-r', { jewel: 'hoop', finish: 'gold', size: 0.25 }], ['lobe2-l lobe2-r', { jewel: 'gem', finish: 'gold', size: 0.25 }], ['lobe3-l', { jewel: 'ball', finish: 'gold', size: 0.2 }],
      ['helix2-l helix2-r', { jewel: 'hoop', finish: 'gold', size: 0.1 }], ['helix3-l', { jewel: 'gem', finish: 'gold', size: 0.25 }], ['tragus-l', { jewel: 'gem', finish: 'gold', size: 0.15, cut: 'star' }], ['conch-r', { jewel: 'gem', finish: 'gold', size: 0.35 }], ['forward-l', { jewel: 'gem', finish: 'gold', size: 0.1 }],
    ],
  },
  {
    id: 'punk', label: 'Punk', hint: 'Steel in the brow, lip, nose and ears', parts: [
      ['lobe-l lobe-r', { jewel: 'spike', size: 0.7, thick: 0.6 }], ['lobe2-l lobe2-r', { jewel: 'bead', size: 0.3 }], ['industrial-l', { jewel: 'ball', size: 0.4, thick: 0.6 }], ['helix2-r helix3-r', { jewel: 'bead', size: 0.2, thick: 0.5 }],
      ['brow-r', { jewel: 'ball', size: 0.4 }], ['septum', { jewel: 'horseshoe', size: 0.35, thick: 0.6 }], ['labret2-l', { jewel: 'bead', size: 0.2, thick: 0.5 }],
    ],
  },
  { id: 'bites', label: 'Snake bites', hint: 'A ball at each side of the lower lip', parts: [['labret2-l labret2-r', { jewel: 'ball', finish: 'black', size: 0.35 }], ['nostril-l', { jewel: 'hoop', finish: 'black', size: 0.1 }], ['lobe-l lobe-r', { jewel: 'plug', finish: 'black', size: 0.3 }]] },
  { id: 'septum', label: 'Septum ring', hint: 'A gold ring in the nose and small ones in the ears', parts: [['septum', { jewel: 'bead', finish: 'gold', size: 0.3 }], ['nostril-r', { jewel: 'gem', finish: 'gold', size: 0.15 }], ['lobe-l lobe-r', { jewel: 'hoop', finish: 'gold', size: 0.35 }]] },
  { id: 'stretched', label: 'Stretched lobes', hint: 'Black tunnels in both lobes', parts: [['lobe-l lobe-r', { jewel: 'tunnel', finish: 'black', size: 0.6 }], ['helix2-l helix2-r', { jewel: 'hoop', finish: 'black', size: 0.1 }]] },
  { id: 'heirloom', label: 'Drop earrings', hint: 'Emeralds on gold chains', parts: [['lobe-l lobe-r', { jewel: 'drop', finish: 'gold', cut: 'drop', stone: GEM_COLOURS.find(({ label }) => label === 'Emerald')?.hex ?? GEM_COLOURS[0].hex, size: 0.55 }]] },
  { id: 'healing', label: 'Just pierced', hint: 'New studs, still red and swollen', parts: [['lobe-l lobe-r nostril-l helix2-l', { jewel: 'ball', finish: 'steel', size: 0.25, fresh: 0.9 }]] },
  { id: 'closing', label: 'Taken out', hint: 'Old holes with nothing in them', parts: [['lobe-l lobe-r lobe2-l lobe2-r nostril-l brow-r labret2-l', { jewel: 'empty', thick: 0.5 }]] },
];
export const PIERCING_SETS: readonly { id: string; label: string; hint: string; worn: Piercings }[] = SETS.map(({ parts, ...words }) => ({
  ...words, worn: parts.reduce<Piercings>((worn, [ids, change]) => withPiercing(worn, ids.split(' '), change), NO_PIERCINGS),
}));
