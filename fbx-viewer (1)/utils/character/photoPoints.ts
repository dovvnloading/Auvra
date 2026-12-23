import type { CharacterKit } from './kit';

/**
 * The places of a face that are found again on a photo of someone, to match a character to it (photoMatch.ts). Left and
 * right are the person's own: their left eye is on the right of a photo of them.
 */

export type PhotoView = 'front' | 'side';

/** Where the skin turns away from the eye, by how high on the unshaped head that is and how far forward it is at least, in decimetres. */
interface Edge { height: number; least: number }

interface Place {
  id: string;
  label: string;
  /** Vertices of the body, on its left or in its middle, and how much of each. */
  at?: Readonly<Record<number, number>>;
  /** Not one place of the skin but whichever is seen at the edge. */
  edge?: Edge;
  /** How many times as far off as others it may be: what is hard to see on a photo, or differs with how brows are plucked. */
  loose?: number;
}

const PAIRS: readonly Place[] = [
  { id: 'eye-out', label: 'Eye, outer corner', at: { 6806: 1 } },
  { id: 'eye-in', label: 'Eye, inner corner', at: { 6850: 1 } },
  { id: 'lid-top', label: 'Upper eyelid, its edge', at: { 6787: 1 } },
  { id: 'lid-bottom', label: 'Lower eyelid, its edge', at: { 6828: 1 } },
  { id: 'brow-in', label: 'Brow, inner end', at: { 6984: 0.5, 6956: 0.5 }, loose: 2 },
  { id: 'brow-top', label: 'Brow, highest point', at: { 6981: 1 }, loose: 2 },
  { id: 'brow-out', label: 'Brow, outer end', at: { 7024: 1 }, loose: 2.5 },
  { id: 'wing', label: 'Side of the nose', at: { 11673: 1 } },
  { id: 'mouth', label: 'Corner of the mouth', at: { 10404: 1 } },
  { id: 'lip-peak', label: 'Upper lip, its peak', at: { 7306: 1 }, loose: 1.3 },
  { id: 'temple', label: 'Edge of the face, by the eye', edge: { height: 7.3, least: 0.75 }, loose: 1.6 },
  { id: 'cheek', label: 'Edge of the face, by the nose', edge: { height: 6.92, least: 0.72 }, loose: 1.3 },
  { id: 'jaw', label: 'Edge of the face, by the mouth', edge: { height: 6.6, least: 0.6 } },
  { id: 'jaw-low', label: 'Jaw, below the mouth', edge: { height: 6.42, least: 0.8 } },
  { id: 'chin-side', label: 'Side of the chin', edge: { height: 6.28, least: 0.9 } },
];

const MIDDLES: readonly Place[] = [
  { id: 'nose-tip', label: 'Tip of the nose', at: { 297: 1 }, loose: 1.6 },
  { id: 'nose-base', label: 'Nose, where the lip begins', at: { 317: 1 } },
  { id: 'lip-top', label: 'Upper lip, its upper edge', at: { 362: 1 } },
  { id: 'lip-over', label: 'Upper lip, its lower edge', at: { 509: 1 } },
  { id: 'lip-under', label: 'Lower lip, its upper edge', at: { 513: 1 } },
  { id: 'lip-bottom', label: 'Lower lip, its lower edge', at: { 492: 1 } },
  { id: 'chin', label: 'Bottom of the chin', edge: { height: 6.2, least: 1.05 } },
];

/** On a photo from the side. Those not in the middle are of the side that is seen. */
const PROFILE: readonly Place[] = [
  { id: 'brow-front', label: 'Forehead, above the brows', at: { 237: 1 }, loose: 1.5 },
  { id: 'nose-root', label: 'Nose, its deepest place between the eyes', at: { 132: 1 } },
  { id: 'nose-tip', label: 'Tip of the nose', at: { 294: 1 } },
  { id: 'nose-base', label: 'Nose, where the lip begins', at: { 317: 1 } },
  { id: 'lip-front', label: 'Upper lip, its foremost', at: { 466: 1 } },
  { id: 'lips-meet', label: 'Where the lips meet', at: { 509: 0.5, 513: 0.5 } },
  { id: 'lower-lip-front', label: 'Lower lip, its foremost', at: { 496: 1 } },
  { id: 'chin-dip', label: 'The dip above the chin', at: { 491: 1 } },
  { id: 'chin-front', label: 'Chin, its foremost', at: { 5162: 1 } },
  { id: 'chin', label: 'Bottom of the chin', at: { 5296: 1 }, loose: 1.3 },
  { id: 'eye-out', label: 'Eye, outer corner', at: { 6806: 1 }, loose: 1.3 },
  { id: 'jaw-back', label: 'Corner of the jaw', at: { 7692: 1 }, loose: 2.5 },
  { id: 'ear-low', label: 'Bottom of the earlobe', at: { 12028: 1 }, loose: 1.5 },
];

/** A place to find on a photo, and the body's vertices it is one of. */
export interface PhotoPoint {
  /** With `-l` or `-r` for one of a pair. */
  id: string;
  label: string;
  /** The person's own left (1) or right (-1), or their middle (0). */
  side: -1 | 0 | 1;
  /** The same on the other side, or itself. */
  twin: string;
  loose: number;
  /** Vertices and how much of each: a place; or for an edge, those one of which is seen there. */
  vertices: Uint16Array;
  weights: Float32Array | null;
}

/** Skin this near in height is of an edge at that height, in decimetres. */
const EDGE_REACH = 0.07;
/** The bottom of the chin is no wider than this either side. */
const CHIN_WIDE = 0.14;

const made = new WeakMap<CharacterKit, Record<PhotoView, readonly PhotoPoint[]>>();

/** All the places to find on a photo from the front or the side, as this kit's body has them. */
export const photoPoints = (kit: CharacterKit, view: PhotoView): readonly PhotoPoint[] => {
  let known = made.get(kit);
  if (!known) {
    const { basePositions: places } = kit;
    const skin = [...new Set(kit.body.corners)].filter((vertex) => vertex < kit.bodyVertexCount && places[vertex * 3 + 1] > 6);
    const nearest = (x: number, y: number, z: number): number => skin.reduce((best, vertex) => {
      const far = Math.hypot(places[vertex * 3] - x, places[vertex * 3 + 1] - y, places[vertex * 3 + 2] - z);
      return far < best.far ? { vertex, far } : best;
    }, { vertex: 0, far: Infinity }).vertex;
    const pointOf = ({ id, label, at, edge, loose = 1 }: Place, side: -1 | 0 | 1): PhotoPoint => {
      const name = (of: -1 | 0 | 1): string => (of ? `${id}-${of > 0 ? 'l' : 'r'}` : id);
      const shared = { id: name(side), label, side, twin: name(side ? (-side as -1 | 1) : 0), loose };
      if (edge) {
        const vertices = skin.filter((vertex) => {
          const [x, y, z] = [places[vertex * 3] * (side || 1), places[vertex * 3 + 1], places[vertex * 3 + 2]];
          return z > edge.least && Math.abs(y - edge.height) < (side ? EDGE_REACH : 0.15) && (side ? x > CHIN_WIDE : Math.abs(x) < CHIN_WIDE);
        });
        return { ...shared, vertices: Uint16Array.from(vertices), weights: null };
      }
      const own = Object.entries(at ?? {});
      const vertices = own.map(([vertex]) => (side < 0 ? nearest(-places[Number(vertex) * 3], places[Number(vertex) * 3 + 1], places[Number(vertex) * 3 + 2]) : Number(vertex)));
      return { ...shared, vertices: Uint16Array.from(vertices), weights: Float32Array.from(own, ([, weight]) => weight) };
    };
    known = {
      front: [...PAIRS.flatMap((place) => [pointOf(place, 1), pointOf(place, -1)]), ...MIDDLES.map((place) => pointOf(place, 0))],
      side: PROFILE.map((place) => pointOf(place, 0)),
    };
    made.set(kit, known);
  }
  return known[view];
};
