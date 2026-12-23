import { fitItem } from './fit';
import type { JewelleryPictures } from './jewellery';
import type { CharacterKit, KitItem } from './kit';
import { FINISHES } from './piercings';
import { Relief } from './relief';
import { mix } from './scalp';
import { Shell, rounded, smoothLine, type PictureOf } from './shell';
import { throughLoops, type TailoredPiece, type Wardrobe } from './tailor/wardrobe';
import { cross, minus, plus, readAt, unit, type Vector } from './vectors';

/**
 * Makes what is on a belt: its buckle and the loop its end is under, and where it goes round trousers their loops over
 * it. Each part lies on the belt as that lies on its wearer, and moves with the place under it, whole.
 *
 * Places are in the kit's decimetres.
 */

const SQUARES = { size: 16, count: 4 } as const;
const SQUARE = { metal: 0, leather: 1, cloth: 2 } as const;
const squareOf = (square: number): PictureOf => (_, step, steps) => {
  const turn = (step / steps) * Math.PI * 2;
  return [(square + 0.5 + 0.2 * Math.cos(turn)) / SQUARES.count, 0.5 + 0.2 * Math.sin(turn)];
};

/** How far from the middle of the front and of the back trousers have loops. */
const LOOPS = { front: [0.8, -0.8], back: [1.05, 0, -1.05] } as const;

/** One side of a belt as it is worn, seen from in front or from behind. */
interface Face { way: 1 | -1; relief: Relief; middle: (across: number) => { at: Vector; half: number } | null }

const faceOf = (belt: KitItem, places: Float32Array, way: 1 | -1): Face => {
  let [low, high] = [Infinity, -Infinity];
  for (let at = 1; at < places.length; at += 3) [low, high] = [Math.min(low, places[at]), Math.max(high, places[at])];
  let [front, back] = [-Infinity, Infinity];
  for (let at = 2; at < places.length; at += 3) [front, back] = [Math.max(front, places[at]), Math.min(back, places[at])];
  const centre = (front + back) / 2;
  const relief = new Relief([-2.4, low - 0.1], [2.4, high + 0.1], 0.02);
  const { corners, triangles } = belt.surface;
  for (let at = 0; at < triangles.length; at += 3) {
    const [a, b, c] = [0, 1, 2].map((corner): Vector => {
      const [x, y, z] = readAt(places, corners[triangles[at + corner]] * 3);
      return [x * way, y, (z - centre) * way];
    });
    if (Math.min(a[2], b[2], c[2]) > 0) relief.add(a, b, c);
  }
  return {
    way,
    relief,
    middle: (across) => {
      let [from, to] = [Infinity, -Infinity];
      for (let y = low - 0.06; y < high + 0.06; y += 0.01) if (relief.at(across, y) > -Infinity) [from, to] = [Math.min(from, y), Math.max(to, y)];
      return to > from ? { at: [across, (from + to) / 2, relief.at(across, (from + to) / 2)], half: (to - from) / 2 } : null;
    },
  };
};

const made = new WeakMap<KitItem, { key: string; item: KitItem | null }>();

export const BUCKLE_ID = 'buckle';

/** What is on a belt, as an add-on, on a body whose kit vertices are at `positions`. The same is given again while nothing about it changes. */
export const buckleOn = (belt: KitItem, { clothes }: { clothes: Wardrobe }, positions: Float32Array): KitItem | null => {
  if (!clothes.waist) return null;
  const places = fitItem(belt, positions);
  const looped = throughLoops(clothes);
  const key = `${looped}/${Array.from({ length: 24 }, (_, at) => Math.round(places[Math.floor((at / 24) * places.length)] * 1e4)).join()}`;
  const before = made.get(belt);
  if (before?.key === key) return before.item;

  const shell = new Shell();
  /** For each part, its first vertex and the belt's vertex that holds it. */
  const parts: { from: number; holds: number }[] = [];
  const part = (near: Vector, make: () => void) => {
    let [best, least] = [0, Infinity];
    for (let vertex = 0; vertex < belt.vertexCount; vertex += 1) {
      const far = Math.hypot(places[vertex * 3] - near[0], places[vertex * 3 + 1] - near[1], places[vertex * 3 + 2] - near[2]);
      if (far < least) [best, least] = [vertex, far];
    }
    parts.push({ from: shell.count, holds: best });
    make();
  };
  let [front, back] = [-Infinity, Infinity];
  for (let at = 2; at < places.length; at += 3) [front, back] = [Math.max(front, places[at]), Math.min(back, places[at])];
  const centre = (front + back) / 2;

  /** A strap over the belt from so far above it to so far below. */
  const strap = (face: Face, across: number, half: number, [above, below]: readonly [number, number], square: number) => {
    const thick = 0.011;
    const seat = face.middle(across);
    if (!seat) return;
    const out = unit([...face.relief.facing(across, seat.at[1], 0.06)] as Vector);
    const real = ([x, y, z]: Vector): Vector => [x * face.way, y, z * face.way + centre];
    const turned = ([x, y, z]: Vector): Vector => [x * face.way, y, z * face.way];
    const up = unit(plus([0, 1, 0], out, -out[1]));
    const beside = cross(up, out);
    const [top, foot] = [seat.half + above, -seat.half - below];
    const line = [[top + 0.004, -0.03], [top + 0.004, 0.006], [top - 0.02, 0.021], [0, 0.023], [-seat.half + 0.01, 0.021], [foot + 0.02, 0.004], [foot, -0.012]]
      .map(([along, high]) => plus(plus(seat.at, up, along), out, high));
    part(real(seat.at), () => shell.bar(smoothLine(line.map(real), 3), turned(beside), () => rounded(half, thick, thick * 0.8), squareOf(square)));
  };

  const facing = faceOf(belt, places, 1);
  const seat = facing.middle(0);
  if (seat) {
    const half = seat.half + 0.035;
    const wide = Math.max(0.15, half * 0.95);
    const [left, right] = [facing.relief.at(-wide, seat.at[1]), facing.relief.at(wide, seat.at[1])];
    // As round as the belly under it, for metal is stiff.
    const round = Math.max(0, (seat.at[2] - (left + right) / 2) / (wide * wide));
    const lean = (facing.relief.at(0, seat.at[1] + seat.half * 0.6) - facing.relief.at(0, seat.at[1] - seat.half * 0.6)) / (seat.half * 1.2);
    const on = (x: number, y: number, high: number): Vector => [x, seat.at[1] + y, seat.at[2] - round * x * x + (Number.isFinite(lean) ? lean * y : 0) + high + centre];
    part([0, seat.at[1], seat.at[2] + centre], () => {
      const corner = 0.045;
      const outline = ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([x, y], quarter) => [0, 0.25, 0.5, 0.75, 1].map((step): Vector => {
        const turn = (quarter + step) * (Math.PI / 2);
        return on(x * (wide - corner) + Math.cos(turn) * corner, y * (half - corner) + Math.sin(turn) * corner, 0.026);
      }));
      const long = outline.flatMap((place, at) => {
        const next = outline[(at + 1) % outline.length];
        return at % 5 === 4 ? [place, ...[0.25, 0.5, 0.75].map((share): Vector => [0, 1, 2].map((axis) => mix(place[axis], next[axis], share)) as Vector)] : [place];
      });
      const bar = mix(0.023, 0.034, Math.min(1, Math.max(0, (half - 0.15) / 0.2)));
      shell.bar(long, [0, 0, 1], () => rounded(0.014, bar, 0.01), squareOf(SQUARE.metal), true);
      // The prong, hinged on one side and lying on the other.
      const prong = [[-wide - 0.012, 0.03], [-wide, 0.05], [-wide * 0.55, 0.038], [0, 0.036], [wide * 0.6, 0.044], [wide + 0.012, 0.052]].map(([x, high]) => on(x, 0, high));
      shell.bar(smoothLine(prong, 3), [0, 0, 1], (along) => rounded(0.011 * mix(1, 0.75, along), 0.016 * mix(1, 0.7, along)), squareOf(SQUARE.metal));
    });
    strap(facing, wide + 0.2, 0.045, [0.008, 0.008], SQUARE.leather);
  }
  if (looped) {
    for (const across of LOOPS.front) strap(facing, across, 0.05, [0.016, 0.075], SQUARE.cloth);
    const behind = faceOf(belt, places, -1);
    for (const across of LOOPS.back) strap(behind, across, 0.05, [0.016, 0.075], SQUARE.cloth);
  }

  const { count } = shell;
  let item: KitItem | null = null;
  if (count) {
    const anchorVertices = new Uint16Array(count * 3);
    const anchorWeights = new Float32Array(count * 3);
    const anchorOffsets = new Float32Array(count * 3);
    parts.forEach(({ from, holds }, at) => {
      const vertices = readAt(belt.anchorVertices, holds * 3);
      const shares = readAt(belt.anchorWeights, holds * 3);
      const under = vertices.reduce<Vector>((sum, vertex, corner) => plus(sum, readAt(positions, vertex * 3), shares[corner]), [0, 0, 0]);
      for (let vertex = from; vertex < (parts[at + 1]?.from ?? count); vertex += 1) {
        anchorVertices.set(vertices, vertex * 3);
        anchorWeights.set(shares, vertex * 3);
        anchorOffsets.set(minus(readAt(shell.places, vertex * 3), under), vertex * 3);
      }
    });
    item = {
      id: BUCKLE_ID, kind: 'gear', label: 'Buckle', depth: 0, vertexCount: count, anchorVertices, anchorWeights, anchorOffsets, scales: [null, null, null],
      surface: { corners: Uint16Array.from({ length: count }, (_, vertex) => vertex), uvs: Float32Array.from(shell.uvs), triangles: Uint16Array.from(shell.triangles) },
      hiddenRuns: null, offSkin: null, underCloth: null, thumbUrl: null, material: { mode: 'opaque' },
    };
  }
  made.set(belt, { key, item });
  return item;
};

const finishOf = ({ look }: TailoredPiece) => FINISHES.find(({ id }) => id === look.metal) ?? FINISHES[1];

export const bucklePictureKey = ({ waist, bottom }: Wardrobe): string => (waist ? [finishOf(waist).id, waist.look.colour, bottom?.look.colour, bottom?.look.fabric].join() : '');

/** The pictures of what is on a belt, as RGBA bytes: its colours, and as glTF packs it how rough each is (green) and how much of it is metal (blue). */
export const bucklePictures = ({ waist, bottom }: Wardrobe): JewelleryPictures => {
  const { size, count } = SQUARES;
  const [colour, surface] = [new Uint8Array(size * count * size * 4).fill(255), new Uint8Array(size * count * size * 4).fill(255)];
  const channels = (hex: string) => [1, 3, 5].map((digit) => Number.parseInt(hex.slice(digit, digit + 2), 16));
  const metal = waist ? finishOf(waist) : FINISHES[1];
  const cloth = channels(bottom?.look.colour ?? '#33496b');
  const squares: readonly (readonly [number[], number, number])[] = [
    [channels(metal.hex), metal.rough + 0.05, metal.metal],
    [channels(waist?.look.colour ?? '#3b2a1e'), 0.5, 0],
    // Denim is paler than its dye: half of its threads are white.
    [bottom?.look.fabric === 'denim' ? cloth.map((value, channel) => mix(value, [150, 156, 168][channel], 0.5)) : cloth, 0.88, 0],
    [[20, 20, 20], 0.8, 0],
  ];
  for (let at = 0; at < size * count * size; at += 1) {
    const [made, rough, metallic] = squares[Math.floor((at % (size * count)) / size)];
    colour.set(made.map(Math.round), at * 4);
    surface.set([255, Math.round(rough * 255), Math.round(metallic * 255)], at * 4);
  }
  return { width: size * count, height: size, colour, surface };
};
