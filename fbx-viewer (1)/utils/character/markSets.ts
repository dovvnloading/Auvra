import { DESIGNS, designOf, WORDS, type Design, type DesignGroup } from './designs';
import type { CharacterKit } from './kit';
import { substanceOf, tidyPlace, type MarkLayer, type Placed, type Stroke, type StrokePoint, type SubstanceId } from './skinMarks';
import { reachOf } from './skinReach';
import type { Vector } from './vectors';

/** Marks to start from: tattoos that go together, what a fight or a muddy field leaves behind, and tattoos at random. */

/** Where tattoos go, on the character's left: near enough to the skin there. The other side is the same with x turned round. */
const SPOTS = {
  shoulder: [2.48, 4.87, 0.3], upperArm: [2.93, 4.18, 0.44], elbow: [3.5, 3.61, 0.4], forearm: [3.93, 3.06, 1.24], wrist: [4.29, 2.61, 1.76], hand: [4.72, 2.03, 2.19],
  breast: [0.96, 4.77, 1.15], chest: [0, 4.63, 1.18], collar: [0.74, 5.43, 0.78], ribs: [1.18, 3.25, 0.35], back: [0, 4.48, -0.46], nape: [0, 5.67, -0.36], shoulderBlade: [0.91, 4.9, -0.59],
  neck: [0.48, 6.09, 0.14], thigh: [1.54, -1.97, 1.08], calf: [1.41, -5.06, 0.07], shin: [1.55, -4.92, 0.33], ankle: [1.92, -7.1, -0.02],
} satisfies Record<string, Vector>;
type SpotName = keyof typeof SPOTS;

/** How wide a tattoo may be there, in millimetres. */
const ROOM: Readonly<Record<SpotName, number>> = {
  shoulder: 95, upperArm: 110, elbow: 70, forearm: 100, wrist: 45, hand: 55, breast: 120, chest: 300, collar: 85, ribs: 120, back: 320, nape: 70, shoulderBlade: 120, neck: 50, thigh: 150, calf: 105, shin: 95, ankle: 50,
};

const mirrored = ([x, y, z]: Vector): Vector => [-x, y, z];

const designAt = (design: string, at: Vector, more: Partial<Placed> & { kind?: SubstanceId; strength?: number } = {}): MarkLayer => {
  const { kind, strength, ...placed } = more;
  const own = designOf(design);
  return {
    kind: kind ?? own?.kind ?? 'ink', name: null, strength: strength ?? 1, hidden: false, strokes: [],
    placed: { design, at: tidyPlace(at), size: own?.size ?? 90, turn: 0, colours: [], flip: false, both: false, words: '', letters: '', picture: null, ...placed },
  };
};

type Line = readonly [from: Vector, to: Vector, bow?: number];

/** Something brushed on along lines near the skin, thin at both ends as a hand does it. */
const brushed = (kit: CharacterKit, kind: SubstanceId, lines: readonly Line[], more: Partial<Omit<Stroke, 'points'>> & { strength?: number } = {}): MarkLayer => {
  const { strength, ...how } = more;
  const usual = substanceOf(kind);
  const reach = reachOf(kit);
  const strokes = lines.map(([begin, end, bow = 0]): Stroke => {
    // From skin to skin: between places off it, the skin nearest goes from corner to corner.
    const [from, to] = [reach.nearest(begin).at, reach.nearest(end).at];
    const steps = Math.max(1, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) / 0.06));
    const points = Array.from({ length: steps + 1 }, (_, step): StrokePoint => {
      const share = step / steps;
      const place = from.map((value, axis) => value + (to[axis] - value) * share + (axis === 1 ? bow * Math.sin(share * Math.PI) : 0)) as Vector;
      return [...tidyPlace(reach.nearest(place).at), Math.round((0.4 + 0.6 * Math.sin(Math.PI * Math.min(0.96, Math.max(0.04, share)))) * 100) / 100];
    });
    return { points, size: usual.size, soft: usual.soft, flow: usual.flow, colour: usual.colour ?? '#000000', rub: false, both: false, ...how };
  });
  return { kind, name: null, strength: strength ?? 1, hidden: false, strokes, placed: null };
};

export interface MarkSet { id: string; label: string; hint: string; group: 'tattoos' | 'marks'; make: (kit: CharacterKit) => readonly MarkLayer[] }

export const MARK_SETS: readonly MarkSet[] = [
  {
    id: 'sailor', label: 'Sailor', hint: 'Swallows, an anchor, a rose and a heart', group: 'tattoos',
    make: () => [
      designAt('swallow', SPOTS.collar, { size: 74, both: true, turn: -12 }), designAt('rose', SPOTS.upperArm, { size: 95 }), designAt('dagger', SPOTS.forearm, { size: 52 }),
      designAt('heart', mirrored(SPOTS.upperArm), { size: 92 }), designAt('anchor', mirrored(SPOTS.forearm), { size: 66 }),
    ],
  },
  {
    id: 'sleeve', label: 'Sleeve', hint: 'One arm covered, from the shoulder to the wrist', group: 'tattoos',
    make: () => [
      designAt('tiger', [2.63, 4.57, 0.39], { size: 118 }), designAt('blossom', [2.82, 4.23, -0.07], { size: 115 }), designAt('blossom', [2.54, 4.07, 0.57], { size: 100, turn: 150 }),
      designAt('wave', [3.58, 3.49, 0.77], { size: 108 }), designAt('koi', [4.01, 3.02, 1.22], { size: 104 }), designAt('blossom', [3.31, 2.86, 0.74], { size: 88, turn: 40 }), designAt('band-surf', SPOTS.wrist, { size: 26 }),
    ],
  },
  {
    id: 'grey', label: 'Black and grey', hint: 'A lion, a watch, a rose and an eagle over the chest', group: 'tattoos',
    make: () => [
      designAt('eagle', SPOTS.chest, { size: 290 }), designAt('lion', SPOTS.upperArm, { size: 118 }), designAt('watch', SPOTS.forearm, { size: 82 }),
      designAt('grey-rose', mirrored(SPOTS.upperArm), { size: 105 }), designAt('raven', mirrored(SPOTS.forearm), { size: 100 }),
    ],
  },
  {
    id: 'blackwork', label: 'Solid black', hint: 'Bold shapes and bands', group: 'tattoos',
    make: () => [
      designAt('blades', [2.55, 4.7, 0.37], { size: 76 }), designAt('band-solid', [3.8, 3.22, 1.05], { size: 28 }), designAt('band-lines', [4.08, 2.85, 1.48], { size: 22 }), designAt('band-peaks', mirrored([3, 4.05, 0.4]), { size: 34 }),
      designAt('sun', mirrored(SPOTS.breast), { size: 92 }), designAt('mandala', mirrored(SPOTS.forearm), { size: 78 }),
    ],
  },
  {
    id: 'fine', label: 'Fine line', hint: 'Small, light and here and there', group: 'tattoos',
    make: () => [
      designAt('bouquet', SPOTS.forearm, { size: 58 }), designAt('butterfly', [0.96, 5.29, 0.93], { size: 46, turn: 14 }), designAt('moon-phases', mirrored(SPOTS.forearm), { size: 92, turn: 90 }),
      designAt('hummingbird', mirrored(SPOTS.shoulder), { size: 58 }), designAt(WORDS, mirrored([0.9, 5.35, 0.8]), { size: 72, words: 'Breathe', letters: 'pen', turn: 8 }),
    ],
  },
  {
    id: 'hard', label: 'Hard years', hint: 'Neck, hands and face', group: 'tattoos',
    make: () => [
      designAt('drop', [0.44, 7.04, 1.37], { size: 7 }), designAt('spade', SPOTS.neck, { size: 34 }), designAt('skull', SPOTS.hand, { size: 48, colours: ['#1a1c22'] }), designAt('web', SPOTS.elbow, { size: 92 }),
      designAt(WORDS, [0, 5.25, 0.95], { size: 175, words: 'No Mercy', letters: 'gothic' }), designAt('band-barbed', mirrored([3.05, 4, 0.4]), { size: 26 }), designAt('dice', mirrored(SPOTS.forearm), { size: 52 }), designAt('cross', mirrored(SPOTS.hand), { size: 26 }),
    ],
  },
  {
    id: 'fight', label: 'After a fight', hint: 'A black eye, a split lip, a bleeding nose and raw knuckles', group: 'marks',
    make: (kit) => [
      brushed(kit, 'bruise', [[[0.22, 7.1, 1.46], [0.52, 7.14, 1.3]], [[0.44, 7.44, 1.36], [0.58, 7.28, 1.2]]], { size: 13, soft: 1, flow: 0.75 }), brushed(kit, 'bruise', [[[-0.42, 6.55, 1.28], [-0.52, 6.78, 1.24]]], { size: 14, soft: 1, flow: 0.6 }),
      brushed(kit, 'cut', [[[0.46, 7.56, 1.34], [0.58, 7.44, 1.2]]], { size: 1.8 }), brushed(kit, 'blood', [[[0.54, 7.48, 1.26], [0.59, 6.98, 1.2]], [[0.08, 6.88, 1.56], [0.09, 6.7, 1.54]], [[-0.16, 6.56, 1.48], [-0.2, 6.32, 1.4]]], { size: 2 }),
      brushed(kit, 'blood', [[[4.72, 1.98, 2.42], [4.8, 1.92, 2.1]]], { size: 5, both: true, flow: 0.6, soft: 0.8 }),
    ],
  },
  {
    id: 'battle', label: 'Battle worn', hint: 'Old claw marks and stitches, blood and dirt', group: 'marks',
    make: (kit) => [
      brushed(kit, 'dirt', [[[0.42, 6.65, 1.32], [0.6, 7.1, 1.2]], [[-0.3, 7.7, 1.42], [0.2, 7.78, 1.47]], [[2.8, 4.5, 0.4], [4, 2.9, 1.3]], [[-3.2, 3.8, 0.4], [-4.2, 2.6, 1.6]]], { size: 24, flow: 0.55, soft: 0.9 }),
      designAt('claws', [0.93, 4.46, 1.29], { size: 130, turn: 20 }), designAt('stitches', mirrored(SPOTS.forearm), { size: 62 }), brushed(kit, 'scar', [[[-0.28, 7.62, 1.46], [-0.32, 7.36, 1.42]], [[-0.36, 7.1, 1.4], [-0.44, 6.76, 1.34]]], { size: 1.7 }),
      designAt('spatter', mirrored([1, 5, 0.95]), { size: 120 }), designAt('spatter', [0.35, 6.85, 1.41], { size: 52, turn: 80 }),
    ],
  },
  {
    id: 'war-paint', label: 'War paint', hint: 'Stripes on the face and a hand on the chest', group: 'marks',
    make: (kit) => [
      brushed(kit, 'paint', [[[0.04, 7.24, 1.56], [0.36, 7.24, 1.42]], [[0.32, 7.24, 1.43], [0.62, 7.2, 1.16]]], { size: 11, colour: '#1b1a19', soft: 0.35, both: true }), designAt('stripes', [0.44, 6.86, 1.35], { size: 38, both: true, colours: ['#a52a22'] }),
      brushed(kit, 'paint', [[[0, 7.98, 1.42], [0, 7.42, 1.54]], [[0, 6.42, 1.52], [0, 6.24, 1.46]]], { size: 2.6, colour: '#c9c2b4', soft: 0.3 }),
      designAt('hand-print', [0.88, 4.65, 1.22], { size: 150, colours: ['#a52a22'] }), designAt('stripes', [2.87, 4.28, 0.37], { size: 78, both: true, colours: ['#a52a22'] }),
    ],
  },
  {
    id: 'mud', label: 'Through the mud', hint: 'Caked on the legs and hands, and smeared higher up', group: 'marks',
    make: (kit) => [
      brushed(kit, 'dirt', [[[1.4, -4.2, 0.5], [1.5, -7.4, 0.4]], [[1.7, -4.4, -0.2], [1.6, -7.3, -0.3]], [[1.1, -4.4, -0.3], [1.3, -7.2, -0.2]], [[1.5, -7.7, 0.4], [1.8, -8, 1.3]]], { size: 42, soft: 0.7, flow: 0.9, both: true }),
      brushed(kit, 'dirt', [[[4.1, 2.7, 1.6], [4.8, 1.9, 2.3]], [[3.6, 3.3, 0.9], [4.1, 2.7, 1.5]]], { size: 26, flow: 0.8, both: true }), brushed(kit, 'dirt', [[[0.55, 7, 1.26], [0.35, 6.66, 1.38]], [[-0.5, 7.7, 1.26], [-0.2, 7.85, 1.46]]], { size: 12, flow: 0.7 }),
      designAt('mud', [1.17, -2.15, 1.02], { size: 190, both: true }), designAt('smear', [2.9, 4.22, 0.43], { size: 105, kind: 'dirt', turn: 60 }),
    ],
  },
  {
    id: 'sweat', label: 'After a run', hint: 'Sweat on the face, neck, chest and back', group: 'marks',
    make: (kit) => [
      brushed(kit, 'wet', [[[0, 7.82, 1.5], [0.5, 7.76, 1.26]], [[0.55, 7.05, 1.25], [0.4, 6.5, 1.28]], [[0.02, 7.35, 1.54], [0.02, 7, 1.66]], [[0.02, 6.78, 1.56], [0.16, 6.76, 1.5]]], { size: 20, soft: 0.9, both: true }),
      brushed(kit, 'wet', [[[0.3, 6, 0.4], [0.2, 5.4, 0.7]], [[-0.3, 6, 0.4], [-0.2, 5.4, 0.7]], [[0, 5.2, 0.9], [0, 3.4, 1.05]], [[0, 5.5, -0.6], [0, 2.4, -0.7]]], { size: 40, soft: 1, flow: 0.8 }),
    ],
  },
  {
    id: 'vitiligo', label: 'Vitiligo', hint: 'Pale patches round the eyes and mouth, on the hands and arms', group: 'marks',
    make: (kit) => [
      brushed(kit, 'pale', [[[0.24, 7.44, 1.45], [0.56, 7.3, 1.24]], [[0.26, 7.06, 1.44], [0.54, 7.1, 1.28]], [[0.5, 7.36, 1.3], [0.6, 7.14, 1.2]]], { size: 14, soft: 0.5, both: true }),
      brushed(kit, 'pale', [[[0.24, 6.74, 1.46], [0.3, 6.52, 1.4]], [[-0.28, 6.7, 1.44], [-0.2, 6.46, 1.44]], [[-0.1, 6.4, 1.5], [0.2, 6.42, 1.45]]], { size: 13, soft: 0.5 }),
      brushed(kit, 'pale', [[[-0.05, 7.98, 1.4], [0.24, 7.84, 1.44]], [[0.2, 7.9, 1.42], [0.32, 8.06, 1.28]]], { size: 17, soft: 0.5 }),
      brushed(kit, 'pale', [[[4.4, 2.35, 1.95], [4.85, 1.7, 2.6]], [[4.75, 2, 2.05], [4.9, 1.6, 2.4]], [[3.35, 3.55, 0.45], [3.5, 3.3, 0.6]]], { size: 20, soft: 0.5, both: true }), brushed(kit, 'pale', [[[0.7, 5.1, 0.95], [1.3, 4.5, 1]], [[-0.4, 3.3, 1.1], [-0.9, 2.7, 1]]], { size: 26, soft: 0.5 }),
      brushed(kit, 'pale', [[[1.3, -3.6, 0.7], [1.4, -4.2, 0.6]]], { size: 30, soft: 0.5, both: true }),
    ],
  },
];

/** Groups of tattoos that suit one another, for tattoos at random. */
const STYLES: readonly (readonly DesignGroup[])[] = [['Classic', 'Small'], ['Realistic', 'Chest and back'], ['Japanese'], ['Fine line', 'Small'], ['Ornament', 'Solid black', 'Bands'], ['Colour'], ['Realistic', 'Fine line', 'Small', 'Bands']];
const ONE_PER_LIMB: readonly SpotName[] = ['shoulder', 'upperArm', 'elbow', 'forearm', 'wrist', 'hand', 'breast', 'collar', 'ribs', 'shoulderBlade', 'neck', 'thigh', 'calf', 'ankle'];
const LIKELY: Partial<Record<SpotName, number>> = { upperArm: 4, forearm: 4, shoulder: 2, hand: 0.6, neck: 0.6, breast: 1.5, elbow: 0.5, wrist: 1 };

/** Tattoos someone might have, `many` of them at most. */
export const randomTattoos = (many: number, random: () => number = Math.random): readonly MarkLayer[] => {
  const oneOf = <T,>(choices: readonly T[]): T => choices[Math.floor(random() * choices.length)];
  const style = oneOf(STYLES);
  const left = DESIGNS.filter((design) => style.includes(design.group));
  const spots = ONE_PER_LIMB.flatMap((name) => [[name, SPOTS[name]], [name, mirrored(SPOTS[name])]] as const);
  const layers: MarkLayer[] = [];
  if (many >= 3 && random() < 0.3) {
    const large = oneOf(DESIGNS.filter(({ group }) => group === 'Chest and back'));
    layers.push(designAt(large.id, random() < 0.5 && large.id !== 'wings' && large.id !== 'phoenix' ? SPOTS.chest : SPOTS.back, { size: large.size }));
  }
  while (layers.length < many && spots.length && left.length) {
    let share = random() * spots.reduce((sum, [name]) => sum + (LIKELY[name] ?? 1), 0);
    let which = spots.findIndex(([name]) => { share -= LIKELY[name] ?? 1; return share < 0; });
    if (which < 0) which = 0;
    const [[name, at]] = spots.splice(which, 1);
    const fits = left.filter((design: Design) => (design.band ? name === 'upperArm' || name === 'forearm' || name === 'wrist' || name === 'calf' || name === 'ankle' : design.size <= ROOM[name] * 1.9));
    if (!fits.length) continue;
    const design = oneOf(fits);
    left.splice(left.indexOf(design), 1);
    const size = design.band ? design.size : Math.min(ROOM[name] * Math.min(1, design.shape), design.size * (0.85 + 0.35 * random()));
    layers.push(designAt(design.id, at, { size: Math.round(size), turn: design.band ? 0 : Math.round((random() - 0.5) * 16) }));
  }
  return layers;
};
