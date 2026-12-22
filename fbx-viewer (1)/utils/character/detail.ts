/**
 * What is painted or grown on a character over its plain skin: freckles and scars, make-up, stubble and beards.
 * Places are the unshaped body's own (decimetres, Y up, facing +Z, the character's left at +X).
 */

/** How much of each there is, 0 to 1. */
export interface SkinDetails {
  freckles: number;
  moles: number;
  /** Which of many arrangements the freckles and moles come in: any number from 0 to 1, each its own. */
  arrangement: number;
  /** How much blood shows in the cheeks, nose and ears. */
  redness: number;
  /** Lines and folds beyond those of the character's age. */
  lines: number;
  stubble: number;
  lipstick: number;
  /** How wet lips look. */
  gloss: number;
  eyeshadow: number;
  eyeliner: number;
  blush: number;
  /** How uneven its colour is. */
  uneven: number;
  /** How far veins stand out on forearms and hands. */
  veins: number;
  /** How red or dark knuckles, elbows and knees are. */
  joints: number;
  /** How brown the sun has made what clothes leave bare. */
  sun: number;
  /** Hair on arms and legs, and on the chest and belly of men. */
  bodyHair: number;
  stretchMarks: number;
  sweat: number;
  grime: number;
  /** Nail polish. */
  nails: number;
}

export const PLAIN_SKIN: Readonly<SkinDetails> = {
  freckles: 0, moles: 0.1, arrangement: 0, redness: 0.4, lines: 0, stubble: 0, lipstick: 0, gloss: 0, eyeshadow: 0, eyeliner: 0, blush: 0,
  uneven: 0.35, veins: 0.3, joints: 0.4, sun: 0, bodyHair: 0, stretchMarks: 0, sweat: 0, grime: 0, nails: 0,
};

/** The colours of what a character wears on its face, as #rrggbb. */
export interface MakeupColours { lipstick: string; eyeshadow: string; blush: string; nails: string }

export const MAKEUP_COLOURS: Readonly<MakeupColours> = { lipstick: '#a02c3a', eyeshadow: '#6e4638', blush: '#c9605c', nails: '#a3142c' };

/** A scar: the strokes that make it, each from one place to another across the front of the face (x, y, x, y), and how wide it is. */
export interface Scar { id: string; label: string; width: number; strokes: readonly (readonly [number, number, number, number])[] }

export const SCARS: readonly Scar[] = [
  { id: 'brow', label: 'Brow', width: 0.013, strokes: [[-0.44, 7.6, -0.39, 7.47], [-0.39, 7.47, -0.37, 7.35]] },
  { id: 'eye', label: 'Over the eye', width: 0.016, strokes: [[0.29, 7.66, 0.33, 7.5], [0.33, 7.5, 0.34, 7.34], [0.35, 7.22, 0.38, 7.06], [0.38, 7.06, 0.44, 6.92]] },
  { id: 'forehead', label: 'Forehead', width: 0.013, strokes: [[-0.3, 7.72, -0.12, 7.68], [-0.12, 7.68, 0.03, 7.6]] },
  { id: 'nose', label: 'Nose', width: 0.013, strokes: [[-0.15, 7.12, 0.0, 7.09], [0.0, 7.09, 0.15, 7.11]] },
  { id: 'cheek', label: 'Cheek', width: 0.016, strokes: [[-0.6, 7.08, -0.46, 6.95], [-0.46, 6.95, -0.36, 6.78]] },
  { id: 'claws', label: 'Claw marks', width: 0.014, strokes: [[0.62, 7.14, 0.42, 6.9], [0.6, 7.0, 0.42, 6.78], [0.56, 6.86, 0.4, 6.66]] },
  { id: 'lip', label: 'Lip', width: 0.012, strokes: [[0.13, 6.79, 0.1, 6.66], [0.1, 6.66, 0.11, 6.52]] },
  { id: 'chin', label: 'Chin', width: 0.013, strokes: [[-0.16, 6.44, -0.04, 6.36], [-0.04, 6.36, 0.05, 6.33]] },
];

/** As many strokes as the painter takes: all scars at once. */
export const MOST_STROKES = SCARS.reduce((sum, { strokes }) => sum + strokes.length, 0);

/** The strokes of some scars, six numbers each: from, to, and how wide at both ends. A scar thins out where it stops. */
export const scarStrokes = (ids: readonly string[]): number[] => SCARS
  .filter(({ id }) => ids.includes(id))
  .flatMap(({ strokes, width }) => strokes.flatMap((stroke, own) => {
    const goesOn = (x: number, y: number) => strokes.some((other, at) => at !== own && ((other[0] === x && other[1] === y) || (other[2] === x && other[3] === y)));
    return [...stroke, goesOn(stroke[0], stroke[1]) ? width : width * 0.3, goesOn(stroke[2], stroke[3]) ? width : width * 0.3];
  }));

/** How a beard grows. Lengths are decimetres. */
export interface BeardStyle {
  id: string;
  label: string;
  /** Which parts of the face it covers, and how fully. */
  parts: Readonly<Partial<Record<BeardPart, number>>>;
  length: number;
  /** How much longer it is on the chin than on the cheeks. */
  chinLength: number;
  /** How far it stands out from the skin where it leaves it, in radians. */
  stands: number;
  /** How many layers of hair lie over one another. */
  layers: number;
}

export type BeardPart = 'moustache' | 'chin' | 'corners' | 'jaw' | 'cheeks' | 'sideburns';

export const BEARDS: readonly BeardStyle[] = [
  { id: 'scruff', label: 'Scruff', parts: { moustache: 0.9, corners: 0.9, chin: 0.95, jaw: 0.95, cheeks: 0.8, sideburns: 0.8 }, length: 0.045, chinLength: 1.1, stands: 0.7, layers: 17 },
  { id: 'moustache', label: 'Moustache', parts: { moustache: 1 }, length: 0.13, chinLength: 1, stands: 0.5, layers: 17 },
  { id: 'goatee', label: 'Goatee', parts: { moustache: 0.95, corners: 0.95, chin: 1 }, length: 0.11, chinLength: 1.7, stands: 0.65, layers: 13 },
  { id: 'short', label: 'Short beard', parts: { moustache: 0.95, corners: 1, chin: 1, jaw: 1, cheeks: 0.9, sideburns: 0.9 }, length: 0.085, chinLength: 1.3, stands: 0.65, layers: 10 },
  { id: 'full', label: 'Full beard', parts: { moustache: 1, corners: 1, chin: 1, jaw: 1, cheeks: 0.95, sideburns: 0.95 }, length: 0.18, chinLength: 1.9, stands: 0.75, layers: 15 },
  { id: 'long', label: 'Long beard', parts: { moustache: 1, corners: 1, chin: 1, jaw: 1, cheeks: 0.92, sideburns: 0.9 }, length: 0.26, chinLength: 4.4, stands: 0.7, layers: 17 },
  { id: 'chinstrap', label: 'Chin strap', parts: { chin: 0.9, jaw: 1, sideburns: 0.95 }, length: 0.075, chinLength: 1.2, stands: 0.65, layers: 10 },
  { id: 'chops', label: 'Mutton chops', parts: { sideburns: 1, cheeks: 1, jaw: 0.7 }, length: 0.16, chinLength: 1, stands: 0.75, layers: 15 },
];

/** Where stubble shows: everywhere a beard can be, thinnest on the cheeks. */
export const STUBBLE_PARTS: Readonly<Record<BeardPart, number>> = { moustache: 1, corners: 0.95, chin: 1, jaw: 1, cheeks: 0.7, sideburns: 0.75 };

const smooth = (from: number, to: number, at: number): number => {
  const share = Math.min(1, Math.max(0, (at - from) / (to - from)));
  return share * share * (3 - 2 * share);
};
/** 1 between two values, falling to 0 over `soft` beyond them. */
const within = (low: number, high: number, soft: number, at: number): number => smooth(low - soft, low + soft, at) * (1 - smooth(high - soft, high + soft, at));

/** The upper edge of the upper lip and the lower edge of the lower one, `across` the mouth (0 its middle, 1 its corner); as lipDepth in skinShaders.ts. */
const lipEdges = (x: number): [number, number] => {
  const across = Math.abs(x) / 0.268;
  const bow = Math.max(0, 1 - across * across);
  return [6.612 + 0.1 * bow ** 0.8 - 0.013 * Math.exp(-((x / 0.03) ** 2)), 6.612 - 0.124 * bow ** 0.62];
};

/** How far back hair may come beside the ear, at a height on the kit's body: to just before the ear's front edge, and further below its lobe. */
export const earFront = (y: number): number => 0.56 + 0.08 * smooth(6.74, 6.88, y);

/** How fully each part of a beard covers a place on the face, and none where it covers less than nothing. `beardCover` in skinShaders.ts paints by the same rule: change both. */
export const beardCover = (parts: BeardStyle['parts'], x: number, y: number, z: number): number => {
  if (y < 5.8 || y > 7.4 || z < 0.45) return 0;
  const side = Math.abs(x);
  const [lipTop, lipBottom] = lipEdges(x);
  // Lips grow no hair.
  const offLips = z > 1.2 && side < 0.29 ? Math.max(smooth(lipTop, lipTop + 0.022, y), 1 - smooth(lipBottom - 0.035, lipBottom - 0.005, y)) : 1;
  const front = smooth(1.08, 1.26, z);
  // The jaw's lower edge from the ear to the chin, and how far below it hair goes on thinning out.
  const under = Math.max(6.1, 6.66 - (z - 0.62) * 0.92);
  const throat = smooth(under - 0.2, under + 0.02, y);
  // The line across the cheek above which nothing grows, from the sideburn to the corner of the mouth.
  const cheekLine = 6.95 - 0.21 * smooth(0.82, 1.36, z);
  // Bare skin before the ear, then thicker and thicker.
  const ear = earFront(y);
  const forward = smooth(ear, ear + 0.1, z);
  const { moustache = 0, corners = 0, chin = 0, jaw = 0, cheeks = 0, sideburns = 0 } = parts;
  const below = 6.825 - 0.125 * (side / 0.3) ** 2;
  // The chin's upper edge: up to the lip in the middle, low beside that, and up again to the corners of the mouth.
  const chinLine = 6.44 + 0.075 * Math.exp(-((side / 0.07) ** 2)) + 0.16 * corners * smooth(0.22, 0.36, side);
  return offLips * Math.max(
    moustache * front * smooth(lipTop, lipTop + 0.02, y) * (1 - smooth(below - 0.05, below + 0.005, y)) * (1 - smooth(0.26, 0.37, side)),
    corners * front * smooth(0.25, 0.33, side) * (1 - smooth(0.35, 0.48, side)) * within(6.34, 6.68, 0.08, y),
    chin * smooth(0.96, 1.12, z) * (1 - smooth(chinLine - 0.07, chinLine + 0.025, y)) * (1 - smooth(0.26, 0.46, side)) * throat,
    jaw * forward * throat * (1 - smooth(under + 0.12, under + 0.3, y)),
    cheeks * forward * throat * (1 - smooth(cheekLine - 0.2, cheekLine + 0.03, y)) * smooth(0.25, 0.4, side),
    sideburns * forward * (1 - smooth(0.78, 0.9, z)) * within(under + 0.1, 7.27, 0.06, y) * smooth(0.5, 0.6, side),
  );
};

/** The parts of a beard as the painter takes them: three numbers each for its upper and lower half. */
export const beardParts = ({ moustache = 0, corners = 0, chin = 0, jaw = 0, cheeks = 0, sideburns = 0 }: BeardStyle['parts'], amount = 1): { upper: number[]; lower: number[] } => ({
  upper: [moustache, corners, chin].map((value) => value * amount), lower: [jaw, cheeks, sideburns].map((value) => value * amount),
});
