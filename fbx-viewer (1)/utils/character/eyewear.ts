import { fitItem } from './fit';
import { frameNamed, isColoured, type FrameMade, type FrameStyle, type Glasses } from './glasses';
import type { JewelleryPictures } from './jewellery';
import type { CharacterKit, KitItem } from './kit';
import { FINISHES } from './piercings';
import { Relief } from './relief';
import { mix, smooth } from './scalp';
import { Shell, rounded, smoothLine, type PictureOf } from './shell';
import type { Flat2 } from './stones';
import { vertexNormals } from './surface';
import { cross, plus, readAt, unit, type Vector } from './vectors';

/**
 * Makes the glasses a character wears: as wide as its head, resting on its nose as far forward as brows, cheeks and lashes
 * need, with arms that run back along its temples and down behind its ears. They are held by the skull, so that they
 * keep their shape whatever the face does.
 *
 * Places are in the kit's decimetres. What is made is the left half; the other is its mirror image.
 */

/** Places on the unshaped body on the left: over the temple before the ear, on top of where the ear meets the head, and behind it, going down. */
const OVER_EAR: readonly Vector[] = [[0.72, 7.34, 0.665], [0.733, 7.37, 0.53], [0.735, 7.3, 0.4], [0.715, 7.2, 0.385], [0.675, 7.08, 0.395]];
/** On the crown, which no movement of the face reaches. */
const CROWN: Vector = [0, 8.25, 0.4];
/** Half the way between the eyes, and half the width of the head by the temples, that frames are drawn for. */
const USUAL = { eye: 0.308, head: 0.72 } as const;
/** How far the front of a frame bends back towards the temples: the reach of the round it is a part of. */
const BEND = 1.35;
/** How far its foot leans towards the cheeks, in radians. */
const LEAN = 0.12;
/** How far down the nose they can slide. */
const SLIDE = 0.27;

/** The picture of a frame: what it is made of on the left, and plain squares of other things down its right side. */
const PICTURE = { width: 256, height: 128, frame: 0.75 } as const;
const SQUARE = { metal: 0, pad: 1, tip: 2 } as const;
const squareOf = (square: number): PictureOf => (_, step, steps) => {
  const turn = (step / steps) * Math.PI * 2;
  return [0.875 + 0.03 * Math.cos(turn), (square + 0.5) / 4 + 0.03 * Math.sin(turn)];
};
/** There and back between 0 and 1. */
const folded = (value: number): number => {
  const at = Math.abs(value) % 2;
  return at > 1 ? 2 - at : at;
};

const nearestTo = (kit: CharacterKit, place: Vector): number => {
  const base = kit.basePositions;
  let [best, least] = [0, Infinity];
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
    const far = Math.hypot(base[vertex * 3] - place[0], base[vertex * 3 + 1] - place[1], base[vertex * 3 + 2] - place[2]);
    if (far < least) [best, least] = [vertex, far];
  }
  return best;
};
/** The vertices glasses are placed by: over and behind each ear, left and right, and the crown. */
const anchors = new WeakMap<CharacterKit, { ears: readonly (readonly [number, number])[]; crown: number }>();
const anchorsOf = (kit: CharacterKit) => {
  let known = anchors.get(kit);
  if (!known) {
    known = { ears: OVER_EAR.map(([x, y, z]) => [nearestTo(kit, [x, y, z]), nearestTo(kit, [-x, y, z])] as const), crown: nearestTo(kit, CROWN) };
    anchors.set(kit, known);
  }
  return known;
};

/** The edge of a lens as so many places evenly along it, each with the way out from it. */
const edgeOf = (points: readonly Flat2[], count: number): { at: Flat2; out: Flat2 }[] => {
  const line = smoothLine(points.map(([x, y]): Vector => [x, y, 0]), 12, true);
  const far = [0];
  line.forEach((place, index) => {
    const next = line[(index + 1) % line.length];
    far.push(far[index] + Math.hypot(next[0] - place[0], next[1] - place[1]));
  });
  const whole = far[line.length];
  let from = 0;
  const even = Array.from({ length: count }, (_, step): Flat2 => {
    const wanted = (step / count) * whole;
    while (far[from + 1] < wanted) from += 1;
    const [a, b] = [line[from], line[(from + 1) % line.length]];
    const share = (wanted - far[from]) / (far[from + 1] - far[from] || 1);
    return [mix(a[0], b[0], share), mix(a[1], b[1], share)];
  });
  return even.map((at, index) => {
    const [before, after] = [even[(index + count - 1) % count], even[(index + 1) % count]];
    const [x, y] = [after[0] - before[0], after[1] - before[1]];
    const length = Math.hypot(x, y) || 1;
    return { at, out: [y / length, -x / length] };
  });
};

/** What a face and head are like where glasses touch them. */
const headOf = (kit: CharacterKit, positions: Float32Array) => {
  const eyes = fitItem(kit.item('eyes')!, positions);
  let [across, height, front, count] = [0, 0, -Infinity, 0];
  for (let at = 0; at < eyes.length; at += 3) {
    across += Math.abs(eyes[at]);
    height += eyes[at + 1];
    front = Math.max(front, eyes[at + 2]);
    count += 1;
  }
  const eye = { x: across / count, y: height / count, front };
  const { corners, triangles } = kit.body;
  const face = new Relief([-0.95, eye.y - 0.8], [0.95, eye.y + 0.5], 0.02);
  const side = new Relief([0.6, eye.y - 0.4], [1.6, eye.y + 0.5], 0.03);
  for (let at = 0; at < triangles.length; at += 3) {
    const [a, b, c] = [0, 1, 2].map((corner) => readAt(positions, corners[triangles[at + corner]] * 3));
    if (Math.max(a[1], b[1], c[1]) < eye.y - 0.8 || Math.min(a[1], b[1], c[1]) > eye.y + 0.5 || Math.max(a[2], b[2], c[2]) < 0.6) continue;
    if (Math.max(a[2], b[2], c[2]) > 0.8) face.add(a, b, c);
    const beside = ([x, y, z]: Vector): Vector => [z, y, Math.abs(x)];
    side.add(beside(a), beside(b), beside(c));
  }
  const facing = vertexNormals(kit.body, positions, kit.bodyVertexCount);
  const { ears, crown } = anchorsOf(kit);
  /** Over the skin at a place by the ears, taken from both of them. */
  const overEar = ears.map(([left, right]) => {
    const [one, other, outOne, outOther] = [readAt(positions, left * 3), readAt(positions, right * 3), readAt(facing, left * 3), readAt(facing, right * 3)];
    return {
      at: [(one[0] - other[0]) / 2, (one[1] + other[1]) / 2, (one[2] + other[2]) / 2] as Vector,
      out: unit([outOne[0] - outOther[0], outOne[1] + outOther[1], outOne[2] + outOther[2]]),
    };
  });
  return { eye, face, side, overEar, crown };
};

interface Made { frame: Shell; lenses: Shell }

const makeOn = (head: ReturnType<typeof headOf>, glasses: Glasses, style: FrameStyle): Made => {
  const { eye, face, side, overEar } = head;
  const scale = ((eye.x / USUAL.eye + overEar[0].at[0] / USUAL.head) / 2) * mix(0.9, 1.15, glasses.size);
  const lean = LEAN + 0.12 * glasses.down;
  const [leanUp, leanOn] = [Math.cos(lean), Math.sin(lean)];
  const height = eye.y - (0.015 + (style.low ?? 0)) * scale - SLIDE * glasses.down;
  let forward = 0;
  /** A place on the front: across from the middle of the face, up from the middle of the lenses, and out of it. */
  const place = (across: number, up: number, out = 0): Vector => [across, height + up * leanUp - out * leanOn, forward - (across * across) / (2 * BEND) + up * leanOn + out * leanUp];

  const edge = edgeOf(style.lens, 64);
  const [most, least] = [Math.max(...style.lens.map(([, y]) => y)), Math.min(...style.lens.map(([, y]) => y))];
  const [outer, inner] = [Math.max(...edge.map(({ at }) => at[0])), Math.min(...edge.map(({ at }) => at[0]))];
  /** How much of each part of a rim is at a place on it. */
  const shares = ([x, y]: Flat2) => [Math.max(0, y / most) ** 2, Math.max(0, x / outer) ** 2, Math.max(0, y / least) ** 2, 0.15];
  const wide = (at: Flat2): number => {
    const [above, beside, below, rest] = shares(at);
    const { rim } = style;
    return ((above * rim[0] + beside * rim[1] + below * rim[2] + rest * ((rim[0] + rim[2]) / 2)) / (above + beside + below + rest)) * scale;
  };
  const deep = ([, y]: Flat2): number => mix(style.deep[1], style.deep[0], smooth(least, most, y)) * scale;
  const middle = (style.gap + (style.rim[0] + style.rim[2]) / 2 - inner) * scale;
  const onLens = ([x, y]: Flat2, out = 0): Vector => place(middle + x * scale, y * scale, out);

  // As far forward as the face needs.
  const clear = (at: Vector, room: number) => { forward = Math.max(forward, face.at(at[0], at[1]) + room - (at[2] - forward)); };
  const nearFace = () => {
    for (const { at, out } of edge) {
      const reach = wide(at) / scale;
      for (const by of [0, reach]) for (const way of [1, -1]) {
        const [x, y, z] = onLens([at[0] + out[0] * by, at[1] + out[1] * by], -deep(at) / 2);
        clear([x * way, y, z], 0.012);
      }
      for (const share of [0.7, 0.35]) for (const way of [1, -1]) {
        const [x, y, z] = onLens([at[0] * share, at[1] * share]);
        clear([x * way, y, z], 0.035);
      }
    }
    // Room for lashes.
    const before = place(eye.x, (eye.y - height) / leanUp);
    forward = Math.max(forward, eye.front + 0.1 - (before[2] - forward));
  };
  nearFace();

  const { bridge } = style;
  const from = middle + (inner * scale) - wide([inner, 0]) * 0.55;
  const steps = 16;
  const thickBridge = Math.min(style.deep[0], Math.max(0.014, style.deep[0])) * scale * 0.92;
  const bridgeAt = (step: number, up: number, out: number): Vector => {
    const across = 1 - (step / steps) * 2;
    const arch = 1 - across * across;
    return place(across * from, up * scale + bridge.arch * scale * arch, out * arch);
  };
  let bow = 0;
  for (let step = 0; step <= steps; step += 1) {
    for (const low of [-1, 0, 1]) {
      const [x, y, z] = bridgeAt(step, bridge.at + (low * bridge.tall) / 2, 0);
      const arch = 1 - (1 - (step / steps) * 2) ** 2;
      if (arch > 0.2) bow = Math.max(bow, (face.at(x, y) + 0.008 + thickBridge / 2 - z) / arch);
    }
  }
  // A bridge bows forward over a nose, but only so far: past that the whole front moves.
  const room = 0.06 * scale;
  forward += Math.max(0, bow - room);
  bow = Math.min(bow, room);

  const frame = new Shell();
  const lenses = new Shell();
  const onFrame: PictureOf = (at) => [
    0.01 + folded((Math.abs(at[0]) * 1.1 + forward - at[2]) / 1.6) * (PICTURE.frame - 0.03), 0.02 + folded((at[1] - height) / 0.8 + 0.5) * 0.96,
  ];
  const [metal, pad, tip] = [squareOf(SQUARE.metal), squareOf(SQUARE.pad), squareOf(SQUARE.tip)];
  const forwards: Vector = [0, -leanOn, leanUp];

  // The rims.
  const ringAt = ({ at, out }: { at: Flat2; out: Flat2 }, width: number, depth: number, lift = 0): Vector[] => {
    const inwards = 0.005 * scale;
    return rounded((width + inwards) / 2, depth / 2).map(([x, y]) => {
      const by = ((width - inwards) / 2 + x) / scale;
      return onLens([at[0] + out[0] * by, at[1] + out[1] * by], y + lift);
    });
  };
  if (style.id === 'browline') {
    const thin = 0.011 * scale;
    frame.tube(edge.map((one) => ringAt(one, thin, thin * 1.5)), metal, true);
    // The bar over it goes from beside the nose to beside the temple.
    const start = edge.findIndex(({ at }) => at[0] < 0 && at[1] < 0.02);
    const turned = [...edge.slice(start), ...edge.slice(0, start)].reverse();
    const above = turned.slice(0, turned.findIndex(({ at }, index) => index > 4 && at[0] > 0 && at[1] < 0.035));
    frame.tube(above.map((one, index) => {
      const ends = Math.min(1, Math.min(index, above.length - 1 - index) / 5);
      return ringAt(one, wide(one.at) * mix(0.45, 1, ends), deep(one.at) * mix(0.6, 1, ends), 0.003);
    }), onFrame);
  } else frame.tube(edge.map((one) => ringAt(one, wide(one.at), deep(one.at))), onFrame, true);

  // The arms: from the corner of the front, along the temple, over the ear and down behind it.
  const corner = edge.reduce((best, one) => (one.at[0] > 0 && Math.abs(one.at[1] - style.arm.at) < Math.abs(best.at[1] - style.arm.at) ? one : best), edge.find(({ at }) => at[0] > 0)!);
  const [tall, thick] = [style.arm.tall * scale, style.arm.thick * scale];
  const [cornerX, cornerY] = [corner.at[0] + (corner.out[0] * wide(corner.at) * 0.4) / scale, corner.at[1] + (corner.out[1] * wide(corner.at) * 0.3) / scale];
  const outside = Math.max(...edge.map(({ at, out }) => at[0] + (out[0] * wide(at)) / scale));
  const fromFront = onLens([cornerX, cornerY], -0.002);
  const turnOut = onLens([outside + 0.012, cornerY], -0.008 * scale);
  const hinge: Vector = [turnOut[0] + thick * 0.42, turnOut[1], turnOut[2] - 0.05 * scale];
  frame.bar(smoothLine([fromFront, turnOut, hinge], 6), [0, 0, 1], (along) => rounded(mix(style.deep[0] * scale, thick, smooth(0, 0.8, along)) / 2, tall / 2), onFrame);
  frame.bar([plus(hinge, [0, 0, 0.018]), plus(hinge, [-thick * 0.3, 0, -0.03])].map((at): Vector => [at[0] - thick * 0.35, at[1], at[2]]), [1, 0, 0], () => rounded(thick * 0.3, tall * 0.32), metal);

  const start: Vector = plus(hinge, [0, 0, -0.005]);
  const rests = overEar.map(({ at, out }) => plus(at, out, thick / 2 + 0.008));
  const line = smoothLine([start, ...[0.33, 0.66].map((share): Vector => [0, 1, 2].map((axis) => mix(start[axis], rests[0][axis], share)) as Vector), ...rests], 8);
  // They keep clear of the temples.
  const kept = line.map(([x, y, z]): number => Math.max(x, z > rests[0][2] + 0.04 ? Math.max(side.at(z, y + tall * 0.4), side.at(z, y - tall * 0.4)) + thick / 2 + 0.004 : x));
  const eased = kept.map((x, at) => Math.max(x, ((kept[at - 1] ?? x) + x * 2 + (kept[at + 1] ?? x)) / 4));
  const arm = line.map(([, y, z], at): Vector => [eased[at], y, z]);
  const sleeve = arm.findIndex(([, , z]) => z < rests[0][2] + 0.02);
  const plain = isColoured(glasses.made) || !style.pads;
  const height2 = (along: number) => tall * (style.pads && !plain ? 1 : mix(1, 0.62, smooth(0, 0.55, along)) + 0.12 * smooth(0.75, 0.95, along));
  frame.bar(arm, [1, 0, 0], (along) => {
    const end = mix(1, 0.55, smooth(0.965, 1, along));
    return rounded((thick / 2) * mix(1, 0.8, along) * end, (height2(along) / 2) * end);
  }, onFrame);
  if (!plain || tall < 0.03) frame.bar(arm.slice(sleeve), [1, 0, 0], (along) => {
    const end = Math.min(1, 0.55 + along * 8, 0.55 + (1 - along) * 8);
    return rounded(0.0115 * scale * end, mix(0.014, 0.019, along) * scale * end);
  }, tip);

  // What rests on the nose.
  const padHeight = height - 0.095 * scale;
  const padAcross = (style.pads ? 0.098 : 0.104) * scale;
  const out = face.facing(padAcross, padHeight, 0.035);
  const skin: Vector = [padAcross, padHeight, face.at(padAcross, padHeight)];
  const upNose = unit(plus([0, 1, 0], out, -out[1]));
  const overNose = cross(upNose, out);
  if (skin[2] > 0) {
    const size: Vector = style.pads ? [0.0165, 0.032, 0.0075] : [0.036, 0.062, 0.017];
    const near = edge.reduce((best, one) => (one.at[0] < 0 && Math.abs(one.at[1] + (style.pads ? 0.02 : 0.08)) < Math.abs(best.at[1] + (style.pads ? 0.02 : 0.08)) ? one : best), edge.find(({ at }) => at[0] < 0)!);
    const resting = plus(skin, out, size[2] * scale * 0.9 + 0.002);
    // The pads of a thick frame are a part of it: they run from its rims to the nose.
    const rim = onLens([near.at[0] + near.out[0] * wide(near.at) * 0.5, near.at[1]], -deep(near.at) * 0.35);
    const seat = style.pads ? resting : [0, 1, 2].map((axis) => mix(resting[axis], rim[axis], 0.5)) as Vector;
    const ways = [overNose, upNose, out].map((way, axis): Vector => [way[0] * size[axis] * scale, way[1] * size[axis] * scale, way[2] * size[axis] * scale]) as [Vector, Vector, Vector];
    frame.pebble(seat, ways, style.pads ? pad : onFrame, 14, 10);
    if (style.pads) {
      const joins = onLens([near.at[0] + near.out[0] * 0.004, near.at[1]], -deep(near.at) * 0.3);
      const back = plus(seat, out, size[2] * scale * 0.7);
      frame.bar(smoothLine([joins, plus([(joins[0] + back[0]) / 2, joins[1] + 0.004, Math.min(joins[2], back[2] + 0.05) - 0.012], [0, 0, 0]), plus(back, out, 0.008), back], 5), [0, 1, 0], () => rounded(0.0042 * scale, 0.0042 * scale), metal);
    }
  }
  if (style.studs) {
    for (const by of [0, 0.03]) {
      const { at, out: away } = corner;
      const seat = onLens([at[0] + away[0] * (wide(at) / scale) * 0.55 - by * 0.6, at[1] + (away[1] * wide(at) * 0.5) / scale + by * 0.45], deep(at) / 2 + (style.id === 'browline' ? 0.003 : 0));
      frame.pebble(seat, [[0.0085 * scale, 0, 0], [0, 0.0085 * scale, 0], [0, 0, 0.004]], metal, 10, 6);
    }
  }

  // The lens: a little rounded out.
  const rings = [1, 0.8, 0.55, 0.28];
  const lens = edgeOf(style.lens, 40);
  const pictureAt = (y: number): readonly [number, number] => [0.5, 1 - (y - least) / (most - least)];
  const first = rings.map((share) => {
    const at = lenses.count;
    for (const { at: [x, y] } of lens) {
      lenses.places.push(...onLens([x * share, y * share], 0.02 * scale * (1 - share * share)));
      lenses.uvs.push(pictureAt(y * share)[0] + 0.2 * x * share, pictureAt(y * share)[1]);
    }
    return at;
  });
  const centre = lenses.count;
  lenses.places.push(...onLens([0, 0], 0.02 * scale));
  lenses.uvs.push(...pictureAt(0));
  for (let point = 0; point < lens.length; point += 1) {
    const next = (point + 1) % lens.length;
    for (let ring = 1; ring < rings.length; ring += 1) {
      const [low, high] = [first[ring - 1], first[ring]];
      lenses.triangles.push(low + point, low + next, high + next, low + point, high + next, high + point);
    }
    lenses.triangles.push(first[rings.length - 1] + point, first[rings.length - 1] + next, centre);
  }

  frame.mirror();
  lenses.mirror();
  // The bridge is one piece over both halves.
  const across = Array.from({ length: steps + 1 }, (_, step) => bridgeAt(step, bridge.at, bow));
  const bridgeTall = bridge.tall * scale;
  frame.bar(across, forwards, (along) => {
    const ends = (2 * along - 1) ** 2;
    return rounded(thickBridge / 2, (bridgeTall / 2) * mix(0.86, 1.12, ends));
  }, style.id === 'browline' ? metal : onFrame);
  if (bridge.second !== undefined) {
    const { second } = bridge;
    const reach = middle - 0.1 * scale;
    frame.bar(Array.from({ length: steps + 1 }, (_, step) => place((1 - (step / steps) * 2) * reach, second * scale + 0.012, bow * 0.5)), forwards, () => rounded(0.0085 * scale, bridgeTall / 2), onFrame);
  }
  return { frame, lenses };
};

const itemOf = (id: string, kind: 'gear' | 'lenses', label: string, { places, uvs, triangles, count }: Shell, crown: number, at: Vector): KitItem => {
  const anchorWeights = new Float32Array(count * 3);
  for (let vertex = 0; vertex < count; vertex += 1) anchorWeights[vertex * 3] = 1;
  return {
    id, kind, label, depth: 0, vertexCount: count,
    anchorVertices: new Uint16Array(count * 3).fill(crown), anchorWeights, anchorOffsets: Float32Array.from(places, (value, index) => value - at[index % 3]), scales: [null, null, null],
    surface: { corners: Uint16Array.from({ length: count }, (_, vertex) => vertex), uvs: Float32Array.from(uvs), triangles: Uint16Array.from(triangles) },
    hiddenRuns: null, offSkin: null, underCloth: null, thumbUrl: null, material: { mode: 'opaque', ...(kind === 'lenses' ? { doubleSided: true } : {}) },
  };
};

export const GLASSES_ID = 'glasses';
export const LENSES_ID = 'lenses';

const worn = new WeakMap<CharacterKit, { key: string; items: KitItem[] }>();

/** The glasses a character wears as add-ons, on a body whose kit vertices are at `positions`. The same are given again while nothing about them changes. */
export const glassesOn = (kit: CharacterKit, glasses: Glasses | null, positions: Float32Array): KitItem[] => {
  const style = glasses && frameNamed(glasses.frame);
  if (!style) return [];
  const head = headOf(kit, positions);
  const { eye, face, side, overEar, crown } = head;
  // The body moves on every shaping, but they only have to be made again if the head did.
  const felt: number[] = [eye.x, eye.y, eye.front, ...overEar.flatMap(({ at, out }) => [...at, ...out]), ...readAt(positions, crown * 3)];
  for (let y = -0.55; y <= 0.35; y += 0.09) {
    for (let x = -0.6; x <= 0.6; x += 0.075) felt.push(face.at(x, eye.y + y));
    for (let z = 0.7; z <= 1.4; z += 0.14) felt.push(side.at(z, eye.y + y));
  }
  const { frame, size, down, made } = glasses;
  const key = JSON.stringify([frame, size, down, isColoured(made), felt.map((value) => (Number.isFinite(value) ? Math.round(value * 1e4) : 0))]);
  const before = worn.get(kit);
  if (before?.key === key) return before.items;
  const { frame: whole, lenses } = makeOn(head, glasses, style);
  const at = readAt(positions, crown * 3);
  const items = [itemOf(GLASSES_ID, 'gear', 'Glasses', whole, crown, at), itemOf(LENSES_ID, 'lenses', 'Lenses', lenses, crown, at)];
  worn.set(kit, { key, items });
  return items;
};

const channels = (hex: string): Vector => [1, 3, 5].map((digit) => Number.parseInt(hex.slice(digit, digit + 2), 16)) as Vector;
/** The metal of the small parts of a frame. */
const metalOf = (made: FrameMade) => FINISHES.find(({ id }) => id === made) ?? FINISHES.find(({ id }) => id === (made === 'tortoise' ? 'gold' : 'steel'))!;

/** Steady noise over a plane, smooth between whole numbers. */
const noise = (x: number, y: number, seed: number): number => {
  const [left, low] = [Math.floor(x), Math.floor(y)];
  const at = (i: number, j: number) => {
    const mixed = Math.imul((i * 374761393 + j * 668265263 + seed * 1442695041) | 0, 1274126177);
    return (((mixed ^ (mixed >>> 13)) >>> 0) % 4096) / 4095;
  };
  const [fx, fy] = [smooth(0, 1, x - left), smooth(0, 1, y - low)];
  return mix(mix(at(left, low), at(left + 1, low), fx), mix(at(left, low + 1), at(left + 1, low + 1), fx), fy);
};

export const framePictureKey = ({ made, colour }: Glasses): string => `${made}/${isColoured(made) ? colour : ''}`;

/** The pictures of what a frame is made of, as RGBA bytes: its colours, and as glTF packs it how rough it is (green) and how much of it is metal (blue). */
export const framePictures = ({ made, colour }: Glasses): JewelleryPictures => {
  const { width, height, frame } = PICTURE;
  const [colours, surface] = [new Uint8Array(width * height * 4).fill(255), new Uint8Array(width * height * 4).fill(255)];
  const metal = metalOf(made);
  const own = FINISHES.find(({ id }) => id === made);
  const ground = own ? channels(own.hex) : channels(colour);
  const [rough, metallic] = own ? [own.rough, own.metal] : [0.13, 0];
  const squares: readonly [Vector, number, number][] = [[channels(metal.hex), metal.rough, metal.metal], [[206, 200, 190], 0.28, 0], [[24, 24, 26], 0.42, 0], [[24, 24, 26], 0.42, 0]];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      if (x >= width * frame) {
        const [square, squareRough, squareMetal] = squares[Math.min(3, Math.floor((y / height) * 4))];
        colours.set(square, at);
        surface.set([255, squareRough * 255, squareMetal * 255], at);
        continue;
      }
      if (made === 'tortoise') {
        // Honey-coloured, with dark clouds drawn out one way.
        const [u, v] = [x / 13, y / 9];
        const cloud = noise(u + 1.4 * noise(u * 0.6, v * 0.6, 3), v, 1) * 0.62 + noise(u * 2.3, v * 2.1, 2) * 0.28 + noise(u * 5, v * 5, 4) * 0.1;
        const dark = smooth(0.4, 0.62, cloud);
        const glow = 1.18 + 0.35 * noise(u * 0.8, v * 0.8, 5);
        colours.set(ground.map((value) => Math.min(255, mix(value * glow, value * 0.16, dark))), at);
      } else colours.set(ground, at);
      surface.set([255, rough * 255, metallic * 255], at);
    }
  }
  return { width, height, colour: colours, surface };
};

export const lensPictureKey = ({ lens, dark, fade, mirror }: Glasses): string => `${lens}/${dark.toFixed(3)}/${fade}/${mirror}`;

/** The pictures of a lens from its top down, its colour with how much of what is behind it is covered. */
export const lensPictures = ({ lens, dark, fade, mirror }: Glasses): JewelleryPictures => {
  const [width, height] = [4, 64];
  const [colours, surface] = [new Uint8Array(width * height * 4), new Uint8Array(width * height * 4).fill(255)];
  const own = channels(lens);
  for (let y = 0; y < height; y += 1) {
    const here = fade ? dark * mix(1, 0.12, smooth(0.12, 0.92, y / height)) : dark;
    // Clear glass takes a little light too, and has no colour of its own.
    const cover = mirror ? mix(0.55, 0.97, here) : mix(0.09, 0.95, here ** 0.8);
    const tint = own.map((value) => (mirror ? mix(230, value, 0.35 + 0.65 * here) : value * mix(0.12, 0.55, here)));
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      colours.set([...tint, cover * 255].map(Math.round), at);
      surface.set([255, (mirror ? 0.06 : 0.03) * 255, mirror ? 170 : 0], at);
    }
  }
  return { width, height, colour: colours, surface };
};
