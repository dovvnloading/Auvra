import type { Marked, Spot } from './photoMatch';

/**
 * COLOURS FROM A PHOTO
 *
 * What colour someone's skin, eyes, brows and hair are on a photo, looked up where the marks of a match say they are.
 * Light makes the same skin light or dark, warm or cold, so what is found is a suggestion to go on from by hand.
 *
 * A colour on a picture is not the thing's own: skin and hair are lit and shine, an iris lies in the shadow of the lids,
 * and brows are half skin. So what is seen is taken back to the setting that looks like it: `toneOf` for skin and
 * `ownColour` for the others, both by how characters with known settings come out on pictures of the stage.
 */

/** A photo's pixels, four bytes each, and how many of the marks' pixels one of them is. */
export interface PhotoPixels { width: number; height: number; data: Uint8ClampedArray; per: number }

export interface PhotoColours {
  /** As #rrggbb; null where nothing could be made out. */
  skin: string | null;
  eyes: string | null;
  brows: string | null;
  hair: string | null;
}

type Colour = readonly [number, number, number];

const hexOf = (colour: Colour): string => `#${colour.map((value) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0')).join('')}`;

/** How much light of each kind a colour is, 0 to 1, and back. */
const lightOf = (colour: Colour): Colour => colour.map((value) => {
  const share = value / 255;
  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
}) as unknown as Colour;
const colourOfLight = (light: Colour): Colour => light.map((value) => 255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * Math.min(1, value) ** (1 / 2.4) - 0.055)) as unknown as Colour;
const brightness = ([r, g, b]: Colour): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** How light, how red rather than green and how yellow rather than blue a colour is, so that as far apart is as different to see. */
const looks = (colour: Colour): Colour => {
  const [r, g, b] = lightOf(colour);
  const bend = (value: number): number => (value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116);
  const x = bend((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
  const y = bend(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = bend((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const apart = (a: Colour, b: Colour): number => {
  const [one, other] = [looks(a), looks(b)];
  return Math.hypot(one[0] - other[0], one[1] - other[1], one[2] - other[2]);
};
const bright = ([r, g, b]: Colour): number => 0.299 * r + 0.587 * g + 0.114 * b;

const middleOf = (list: readonly number[]): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
/** The middle one of many colours, each channel by itself. */
const usual = (colours: readonly Colour[]): Colour | null => (colours.length ? [0, 1, 2].map((channel) => middleOf(colours.map((colour) => colour[channel]))) as unknown as Colour : null);

const pixelAt = ({ width, height, data, per }: PhotoPixels, [x, y]: Spot): Colour | null => {
  const [column, row] = [Math.floor(x / per), Math.floor(y / per)];
  if (column < 0 || row < 0 || column >= width || row >= height) return null;
  const at = (row * width + column) * 4;
  return [data[at], data[at + 1], data[at + 2]];
};

/** The usual colour in a small round piece of a photo: what is picked by clicking on it. */
export const colourAt = (photo: PhotoPixels, middle: Spot, reach: number): string | null => {
  const found: Colour[] = [];
  const step = Math.max(photo.per, reach / 6);
  for (let y = -reach; y <= reach; y += step) for (let x = -reach; x <= reach; x += step) {
    const pixel = x * x + y * y <= reach * reach ? pixelAt(photo, [middle[0] + x, middle[1] + y]) : null;
    if (pixel) found.push(pixel);
  }
  const colour = usual(found);
  return colour && hexOf(colour);
};

const colourOf = (hex: string): Colour => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as unknown as Colour;

/** How light skin is says what tone it has. Its hue says more of the lamp: fair skin in warm light is as red as dark skin. */
const HUE_COUNTS = 0.3;

/** What the skin of a face looks like on a picture in usual light, for skin tones from 0 to 1 a tenth apart. */
const SKIN_SEEN = ['#debb9b', '#d8b290', '#d1a785', '#c99c79', '#bf8f6d', '#b38160', '#a57354', '#966448', '#84553d', '#734734', '#613b2d'].map((hex) => looks(colourOf(hex)));

/** The skin tone that comes nearest to a colour. */
export const toneOf = (hex: string): number => {
  const [light, red, yellow] = looks(colourOf(hex));
  let best = { tone: 0, off: Infinity };
  for (let step = 0; step <= 100; step += 1) {
    const low = Math.min(SKIN_SEEN.length - 2, Math.floor(step / 10));
    const seen = SKIN_SEEN[low].map((value, at) => value + (SKIN_SEEN[low + 1][at] - value) * (step / 10 - low));
    const off = Math.hypot(seen[0] - light, (seen[1] - red) * HUE_COUNTS, (seen[2] - yellow) * HUE_COUNTS);
    if (off < best.off) best = { tone: step / 100, off };
  }
  return best.tone;
};

/** How bright hair is seen to be, and how bright it is itself: black hair shines, and fair hair is as good as white in the light. */
const HAIR_SEEN = [[0, 0], [0.02, 0.003], [0.026, 0.012], [0.038, 0.028], [0.07, 0.053], [0.17, 0.13], [0.37, 0.26], [0.54, 0.38], [0.67, 0.63], [1, 1]] as const;
/** Of the light of the skin round them, how much black brows leave and how much more white ones do, for each kind of light. */
const [BROWS_LEAST, BROWS_MORE] = [[0.085, 0.068, 0.06], [0.275, 0.202, 0.19]] as const;

/** Dark brown, as bright as 1. */
const BROWN: Colour = [1.65, 0.86, 0.5];

/** The colour to give eyes, brows or hair for them to look on the character as they do on the photo. */
export const ownColour = (part: 'eyes' | 'brows' | 'hair', seen: string, skin: string | null): string => {
  const light = lightOf(colourOf(seen));
  // The shadow of the lids, and what little light gets into it from all round.
  if (part === 'eyes') {
    const own = light.map((value) => Math.max(0, value - 0.008) / 0.42) as unknown as Colour;
    // Brown eyes are dark; brighter ones are lids that were seen with them.
    const most = own[0] > own[2] ? 0.07 + 0.3 * (own[2] / own[0]) : 1;
    return hexOf(colourOfLight(own.map((value) => value * Math.min(1, most / Math.max(1e-6, brightness(own)))) as unknown as Colour));
  }
  if (part === 'brows' && skin) {
    const round = lightOf(colourOf(skin));
    const own = light.map((value, at) => 0.7 * Math.min(1, Math.max(0.05, (value / Math.max(1e-3, round[at]) - BROWS_LEAST[at]) / BROWS_MORE[at])) ** 1.8) as unknown as Colour;
    // Of dark ones too little light comes back to tell their hue by, so they are brown.
    const lit = brightness(own);
    const told = Math.min(1, lit / 0.2);
    return hexOf(colourOfLight(own.map((value, at) => value * told + lit * BROWN[at] * (1 - told)) as unknown as Colour));
  }
  const lit = brightness(light);
  const at = Math.max(1, HAIR_SEEN.findIndex(([value]) => value >= lit));
  const [[fromSeen, fromOwn], [toSeen, toOwn]] = [HAIR_SEEN[at - 1], HAIR_SEEN[at]];
  // The shine on black hair is as bright as dark brown hair, but has no colour.
  const shine = lit < 0.05 ? Math.min(1, Math.max(0.25, ((light[0] - light[2]) / Math.max(1e-6, light[0]) - 0.2) / 0.5)) : 1;
  const own = Math.max(0.003, shine * (fromOwn + (toOwn - fromOwn) * ((lit - fromSeen) / (toSeen - fromSeen))));
  return hexOf(colourOfLight(light.map((value) => value * (own / Math.max(1e-6, lit))) as unknown as Colour));
};

const between = (a: Spot, b: Spot, share: number): Spot => [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];

/** Pixels of a round piece of the photo that pass. */
const around = (photo: PhotoPixels, middle: Spot, reach: number, passes: (off: number, x: number, y: number) => boolean = () => true): Colour[] => {
  const out: Colour[] = [];
  const step = Math.max(photo.per, reach / 14);
  for (let y = -reach; y <= reach; y += step) for (let x = -reach; x <= reach; x += step) {
    const off = Math.hypot(x, y) / reach;
    const pixel = off <= 1 && passes(off, x, y) ? pixelAt(photo, [middle[0] + x, middle[1] + y]) : null;
    if (pixel) out.push(pixel);
  }
  return out;
};

/** Of pixels, those from one share to another by how bright they are. */
const byLight = (pixels: Colour[], from: number, to: number): Colour[] => pixels.sort((a, b) => bright(a) - bright(b)).slice(Math.floor(pixels.length * from), Math.ceil(pixels.length * to));

/** How large an iris is against the eye, from corner to corner, half its width. */
const IRIS = 0.2;
/** Hair and a background this near to one another, or to skin, are not told apart. */
const UNLIKE = 14;
const LEAST_PIXELS = 12;

/** Brown eyes on a small photo look red from the lids round them, and from a flash. No iris is, so green is made up for. */
const withoutRed = ([r, g, b]: Colour): Colour => (r > b ? [r, Math.max(g, b + (r - b) * 0.42), b] : [r, g, b]);

const irisColour = (photo: PhotoPixels, marked: Marked, side: 'l' | 'r'): Colour | null => {
  const [out, inner, top, low] = ['eye-out', 'eye-in', 'lid-top', 'lid-bottom'].map((id) => marked[`${id}-${side}`]);
  if (!out || !inner || !top || !low) return null;
  const wide = Math.hypot(out[0] - inner[0], out[1] - inner[1]);
  const open = Math.hypot(top[0] - low[0], top[1] - low[1]);
  // Between lids that nearly meet there is only shadow and lashes.
  if (open < wide * 0.16) return null;
  const reach = wide * IRIS;
  const [ax, ay] = [(out[0] - inner[0]) / wide, (out[1] - inner[1]) / wide];
  const home = between(between(out, inner, 0.5), between(top, low, 0.5), 0.6);
  // It looks somewhere: the iris is the darkest round thing there.
  let [middle, darkest] = [home, Infinity];
  for (let aside = -0.24; aside <= 0.241; aside += 0.04) for (let down = -0.06; down <= 0.061; down += 0.03) {
    const at: Spot = [home[0] + (ax * aside - ay * down) * wide, home[1] + (ay * aside + ax * down) * wide];
    const seen = around(photo, at, reach);
    if (!seen.length) continue;
    const dark = seen.reduce((sum, pixel) => sum + bright(pixel), 0) / seen.length + Math.abs(aside) * 60;
    if (dark < darkest) [middle, darkest] = [at, dark];
  }
  const half = open / 2;
  const lids = between(top, low, 0.5);
  /** In the ring round the pupil, and not under a lid. */
  const ring = around(photo, middle, reach, (off, x, y) => off > 0.48 && off < 0.88 && Math.abs((middle[0] + x - lids[0]) * -ay + (middle[1] + y - lids[1]) * ax) < half * 0.62);
  // The darkest are lashes and their shadow, the brightest a light that shines in it.
  const colour = ring.length < LEAST_PIXELS ? null : usual(byLight(ring, 0.3, 0.85));
  return colour && withoutRed(colour);
};

/** The colours of whoever is on a photo that was marked from the front. */
export const photoColours = (photo: PhotoPixels, marked: Marked): PhotoColours => {
  const sides = (['l', 'r'] as const).map((side) => ({ eye: marked[`eye-out-${side}`], inner: marked[`eye-in-${side}`], low: marked[`lid-bottom-${side}`], wing: marked[`wing-${side}`], mouth: marked[`mouth-${side}`], brow: [marked[`brow-in-${side}`], marked[`brow-top-${side}`], marked[`brow-out-${side}`]] as const }));
  const [left, right] = sides;
  if (!left.eye || !right.eye || !left.mouth || !right.mouth) return { skin: null, eyes: null, brows: null, hair: null };
  const across = Math.hypot(left.eye[0] - right.eye[0], left.eye[1] - right.eye[1]);
  const eyes = between(left.eye, right.eye, 0.5);
  const mouth = between(left.mouth, right.mouth, 0.5);
  const down: Spot = [(mouth[0] - eyes[0]) / across, (mouth[1] - eyes[1]) / across];
  const long = Math.hypot(...down);
  /** A place in the middle of the face, up from the eyes by a share of how far apart they are, and to the person's left. */
  const over = (up: number, aside = 0): Spot => [eyes[0] - (down[0] / long) * up * across + (down[1] / long) * aside * across, eyes[1] - (down[1] / long) * up * across - (down[0] / long) * aside * across];

  // The cheeks and the forehead. The lit half says what the skin is like, the other how it is lit.
  const skins = [...sides.flatMap(({ eye, mouth: corner }) => around(photo, between(eye!, corner!, 0.5), across * 0.09)), ...around(photo, over(0.5), across * 0.08)];
  const skin = usual(byLight(skins, 0.45, 0.95));

  const irises = (['l', 'r'] as const).map((side) => irisColour(photo, marked, side)).filter((colour) => colour !== null);
  const iris = irises.length ? ([0, 1, 2].map((channel) => irises.reduce((sum, colour) => sum + colour[channel], 0) / irises.length) as unknown as Colour) : null;

  let brows: Colour | null = null;
  let hair: Colour | null = null;
  if (skin) {
    const inBrows = sides.flatMap(({ brow: [one, top, end] }) => (one && top && end ? [0.25, 0.5, 0.75].flatMap((share) => [between(one, top, share), between(top, end, share * 0.8)]) : []).flatMap((at) => around(photo, at, across * 0.05)));
    const dark = byLight(inBrows, 0.05, 0.4);
    const found = dark.length < LEAST_PIXELS ? null : usual(dark);
    // Fair brows are hardly there: better none than a brow the colour of skin.
    if (found && apart(found, skin) > UNLIKE) brows = found;

    // Hair is what lies round the forehead and is neither skin nor what lies behind the head, seen at the photo's upper corners.
    const { width, height, per } = photo;
    const behind = [[0.03, 0.04], [0.97, 0.04], [0.03, 0.3], [0.97, 0.3]].map(([x, y]) => usual(around(photo, [x * width * per, y * height * per], Math.min(width, height) * per * 0.025))).filter((colour) => colour !== null);
    const above: Colour[] = [];
    for (let up = 0.85; up <= 1.35; up += 0.05) for (let aside = -0.6; aside <= 0.6; aside += 0.06) {
      const pixel = usual(around(photo, over(up, aside), across * 0.012));
      if (pixel && apart(pixel, skin) > UNLIKE && behind.every((colour) => apart(pixel, colour) > UNLIKE)) above.push(pixel);
    }
    if (above.length > 40) hair = usual(byLight(above, 0.15, 0.6));
  }
  return { skin: skin && hexOf(skin), eyes: iris && hexOf(iris), brows: brows && hexOf(brows), hair: hair && hexOf(hair) };
};
