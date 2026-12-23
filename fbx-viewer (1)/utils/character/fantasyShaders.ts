import { PUPILS, SKIN_PATTERNS, type Fantasy, type FantasyEyes, type Pupil } from './fantasy';
import type { HornRoot } from './horns';

/**
 * Skin of any colour, its patterns and its scales, for the skin's shaders (skinShaders.ts), in places on the body as the
 * kit has it before it is shaped; and the shapes a pupil can have, for the eyes'.
 */

/**
 * The stripes of a face, each a bend from one place by way of another to a third, and half its width in the middle: round the
 * head from the middle of the face, and up from the feet, in decimetres. Both sides have them, and no two people quite the same.
 */
const FACE_STRIPES: readonly (readonly [number, number, number, number, number, number, number])[] = [
  // The forehead: bars one over the other, joined in the middle.
  [-0.24, 7.74, 0, 7.58, 0.24, 7.74, 0.02],
  [-0.4, 7.9, 0, 7.7, 0.4, 7.9, 0.026],
  [-0.5, 8.06, 0, 7.84, 0.5, 8.06, 0.03],
  [0, 7.57, 0.012, 7.72, 0, 7.98, 0.014],
  [0.34, 7.62, 0.42, 7.72, 0.62, 7.78, 0.02],
  // From the brow and the eye back over the temple.
  [0.56, 7.52, 0.74, 7.66, 0.98, 7.62, 0.03],
  [0.53, 7.27, 0.72, 7.3, 0.98, 7.45, 0.026],
  // Round the cheeks to the jaw.
  [0.56, 7.13, 0.82, 7.1, 0.9, 6.84, 0.027],
  [0.86, 7.24, 1.12, 7.1, 1.08, 6.7, 0.034],
  [0.5, 6.95, 0.7, 6.92, 0.74, 6.68, 0.021],
  [1, 6.6, 0.92, 6.44, 0.66, 6.38, 0.03],
  [0.7, 6.56, 0.62, 6.46, 0.46, 6.42, 0.018],
  // Down beside the nose.
  [0.11, 7.27, 0.17, 7.14, 0.15, 6.99, 0.011],
];
/** Where whiskers would grow, and how large the dots there are. */
const WHISKERS: readonly (readonly [number, number, number])[] = [[0.2, 6.83, 0.012], [0.27, 6.86, 0.012], [0.34, 6.87, 0.01], [0.24, 6.78, 0.011], [0.31, 6.8, 0.01]];
const float = (value: number): string => (Number.isInteger(value) ? value.toFixed(1) : String(value));

/** What of a character's fantasy parts shows on its skin. */
export interface FantasySkinLook extends Pick<Fantasy, 'skin' | 'pattern' | 'scales'> { /** Where horns come out of the skin. */ roots: readonly HornRoot[] }
const MOST_ROOTS = 4;

/** Millimetres across a scale at its smallest and largest, on the body; those of the face and hands are finer. */
const SCALE_SIZES = [3.5, 21] as const;

const channel = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const linear = (hex: string): number[] => [1, 3, 5].map((at) => channel(Number.parseInt(hex.slice(at, at + 2), 16) / 255));

const rootValues = (roots: readonly HornRoot[]): Record<string, number | Float32Array> => {
  const [rootPlaces, rootWays] = [new Float32Array(MOST_ROOTS * 4), new Float32Array(MOST_ROOTS * 4)];
  roots.slice(0, MOST_ROOTS).forEach(({ at, way, thick }, one) => {
    rootPlaces.set([...at, thick], one * 4);
    rootWays.set(way, one * 4);
  });
  return { rootPlaces, rootWays, rootCount: Math.min(MOST_ROOTS, roots.length) };
};

/** The values of FANTASY_SKIN for a look. */
export const fantasyValues = ({ skin, pattern, scales, roots }: FantasySkinLook): Record<string, number | number[] | Float32Array> => ({
  ...rootValues(roots),
  dyed: skin.colour ? [...linear(skin.colour), skin.amount] : [0, 0, 0, 0],
  paler: skin.under,
  patterned: pattern.kind ? [...linear(pattern.colour), pattern.amount] : [0, 0, 0, 0],
  patternForm: [pattern.kind ? SKIN_PATTERNS.findIndex(({ id }) => id === pattern.kind) + 1 : 0, 0.45 * 4 ** pattern.size],
  scaled: [scales.amount, SCALE_SIZES[0] * (SCALE_SIZES[1] / SCALE_SIZES[0]) ** scales.size, scales.shine],
  scaleColour: scales.colour ? [...linear(scales.colour), 1] : [0, 0, 0, 0],
});

/** What of a look raises or smooths the skin, in a word, and all that shows of it. */
export const fantasyReliefKey = ({ pattern, scales, roots }: FantasySkinLook): string => `${roots.map(({ at, way, thick }) => [...at, ...way, thick].map((value) => value.toFixed(3)).join()).join(';')}/${scales.amount ? [scales.amount, scales.size, scales.shine].join() : ''}/${pattern.kind === 'cracks' ? [pattern.size, pattern.amount].join() : ''}`;
export const fantasyColourKey = ({ skin, pattern, scales }: FantasySkinLook): string => JSON.stringify([
  skin.colour ? [skin.colour, skin.amount] : 0, skin.under, pattern.kind && pattern.amount ? pattern : 0, scales.amount ? scales : 0,
]);

/** How dark skin is once dyed, as a skin tone (0 the lightest, 1 the darkest). */
export const dyedTone = (tone: number, { skin }: FantasySkinLook): number => {
  if (!skin.colour) return tone;
  const [r, g, b] = linear(skin.colour);
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return tone + (Math.min(1, Math.max(0, 1 - Math.sqrt(light) * 1.45)) - tone) * skin.amount;
};

/** For the relief and the colour of skin, given the loop over a cell and those round it. It needs TOOLS and naturalSkin. */
export const fantasySkin = (eachNeighbour: string): string => /* glsl */ `
/** The skin's colour in linear light and how much of it, and how much paler it is below. */
uniform vec4 dyed;
uniform float paler;
/** Where horns come out of the left side or the middle, with how thick they are, and which way they go. */
uniform vec4 rootPlaces[${MOST_ROOTS}];
uniform vec4 rootWays[${MOST_ROOTS}];
uniform float rootCount;
/** How near a place is to where a horn comes out, 0 to 1, and how far that is in turns of the folds about it. */
vec2 besideHorn(vec3 at) {
  vec2 found = vec2(0.0);
  for (int one = 0; one < int(rootCount + 0.5); one++) {
    vec3 off = at - rootPlaces[one].xyz;
    float thick = rootPlaces[one].w;
    // Behind where it starts, from there.
    float along = max(-0.25 * thick, dot(off, rootWays[one].xyz));
    float past = length(off - rootWays[one].xyz * along) / thick - 1.0;
    float here = smoothstep(1.15, 0.0, past + 0.7 * (noise(at * 11.0) - 0.5) + 0.3 * (noise(at * 34.0) - 0.5)) * step(along, 4.0 * thick);
    if (here > found.x) found = vec2(here, past);
  }
  return found;
}
/** The pattern: its colour and how strong it is, which of SKIN_PATTERNS it is (from 1) and how large. */
uniform vec4 patterned;
uniform vec2 patternForm;
/** Scales: how much they cover, how large they are (mm) and how they shine, and their colour, if they have their own. */
uniform vec3 scaled;
uniform vec4 scaleColour;

/** How far a place is on the back and the outside of the body: 1 there, 0 on the throat, the belly, the palms and the insides of arms and legs. */
float upperSide(vec3 at, Limb limb) {
  float trunk = smoothstep(1.0, 0.25, at.z - 0.25 * smoothstep(0.6, 1.5, at.x));
  // On the head: all but the muzzle, the chin and the throat.
  float head = 1.0 - max(oval(at, vec3(0.0, 6.55, 1.5), vec3(0.62, 0.55, 0.85)), 0.95 * smoothstep(6.5, 6.05, at.y) * smoothstep(0.3, 0.9, at.z));
  float side = mix(trunk, head, smoothstep(5.75, 6.25, at.y));
  side = mix(side, smoothstep(-0.55, 0.35, backOfArm(limb)), limb.arm);
  float leg = smoothstep(-0.85, 0.05, dot(normalize(limb.off + 1e-5), normalize(vec3(0.95, 0.0, 0.2))));
  // The soles.
  leg *= smoothstep(-8.25, -8.05, at.y);
  return mix(side, leg, limb.leg);
}

/** Skin as it would be with \`dye\` for its plain colour: its own light and dark kept, and \`redder\` of what makes it redder here than there. */
vec3 dyedSkin(vec3 colour, vec3 plain, vec3 dye, float redder) {
  float shade = lightOf(colour) / max(lightOf(plain), 1e-3);
  vec3 ratio = colour / max(plain, vec3(1e-3));
  return dye * mix(vec3(shade), min(ratio, vec3(2.5)), redder);
}

/** The body's places drawn larger on the head and the hands, so what is laid out in them is finer there, without a break where it becomes so. */
vec3 finerSpace(vec3 place, float head, float hand) {
  float side = place.x < 0.0 ? -1.0 : 1.0;
  float handy = smoothstep(3.8, 4.7, abs(place.x)) * smoothstep(3.0, 2.2, place.y) * step(0.8, place.y);
  return place + (place - vec3(0.0, 6.2, 0.8)) * head * smoothstep(5.3, 7.1, place.y) + (place - vec3(side * 4.31, 2.45, 1.76)) * hand * handy;
}

/** How far along the body a place is, from the nose back and down to the ends of arms and legs (decimetres, and closer on the head): stripes run across this. */
float alongBody(vec3 at, Limb limb) {
  float arm = 5.25 - 2.27 * limb.along;
  float along = mix(at.y, arm, limb.arm);
  float head = 6.07 + 2.0 * (0.98 - length((at - vec3(0.0, 6.95, 1.5)) * vec3(1.0, 1.0, 0.8)));
  return mix(along, head, smoothstep(5.9, 6.9, at.y));
}

/** A scale: how much of a place is on one, how far it stands out there (0 to 1), and a number of its own. */
vec3 scaleAt(vec3 place, float texel) {
  if (scaled.x <= 0.0) return vec3(0.0);
  vec3 q = finerSpace(place, 0.75, 0.8) * 100.0 / scaled.y;
  vec3 first = floor(q);
  float nearest = 9.0;
  float next = 9.0;
  vec3 off = vec3(0.0);
  vec3 own = vec3(0.0);
  ${eachNeighbour}
    vec3 there = first + vec3(x, y, z);
    vec3 one = scattered(there + 37.0);
    vec3 to = there + 0.5 + (one - 0.5) * 0.72 - q;
    float away = dot(to, to);
    if (away < nearest) { next = nearest; nearest = away; off = to; own = one; }
    else next = min(next, away);
  }
  // Each is there or not as a whole, by where its middle is: the back and the outsides first, the front of the face last.
  vec3 middle = oneSide(place + off * scaled.y * 0.0055);
  Limb limb = limbAt(middle);
  float first_ = 0.3 + 0.62 * upperSide(middle, limb)
    - 0.42 * oval(middle, vec3(0.0, 7.0, 1.6), vec3(0.62, 0.95, 0.75)) + 0.3 * oval(middle, vec3(0.62, 7.15, 0.95), vec3(0.28, 0.55, 0.4)) + 0.2 * oval(middle, vec3(0.2, 7.95, 1.2), vec3(0.6, 0.3, 0.5));
  first_ += 0.34 * (clouds(middle * 1.7 + 25.0) - 0.5) + 0.16 * (own.x - 0.5);
  float there = smoothstep(0.0, 0.04, first_ - (1.02 - 1.12 * scaled.x));
  // None on the lips and hardly any on the lids.
  float mouth = place.z > 1.15 && abs(place.x) < 0.29 ? smoothstep(-0.05, -0.01, lipDepth(place)) : 0.0;
  there *= (1.0 - mouth) * (1.0 - 0.9 * eyelidShare(place));
  float edge = (sqrt(next) - sqrt(nearest)) * scaled.y;
  float seam = max(0.35, 1.1 * texel);
  float on = smoothstep(0.15 * seam, 1.6 * seam, edge);
  // Rising towards its far end, which lies over the next one's root.
  vec3 way = limb.arm + limb.leg > 0.4 ? limb.way : vec3(0.0, -1.0, 0.0);
  float lap = clamp(0.5 - 0.75 * dot(off, way), 0.0, 1.0);
  return vec3(there, on * mix(0.45, 1.0, lap) * mix(0.75, 1.0, smoothstep(0.0, 0.3 * scaled.y, edge)), own.z);
}

/** How far inside a stripe a place is, as a share of the stripe's width there (above 0 inside), with the stripe running out to a point at both its ends. */
float inStripe(vec2 at, vec2 from, vec2 by, vec2 to, float half_) {
  float most = -9.0;
  vec2 last = from;
  for (int step_ = 1; step_ <= 8; step_ += 1) {
    float t = float(step_) / 8.0;
    vec2 next = mix(mix(from, by, t), mix(by, to, t), t);
    vec2 way = next - last;
    float on = clamp(dot(at - last, way) / max(dot(way, way), 1e-8), 0.0, 1.0);
    float along = t - 0.125 + 0.125 * on;
    float wide = half_ * pow(max(4.0 * along * (1.0 - along), 0.0), 0.6);
    most = max(most, (wide - length(at - last - way * on)) / half_);
    last = next;
  }
  return most;
}

/** The stripes of a face at a place, 0 to 1, \`wider\` than they are drawn. */
float faceStripes(vec3 at, float wider, float ragged) {
  vec2 flat_ = vec2(0.9 * atan(at.x, at.z - 0.55), at.y);
  float found = -9.0;
${FACE_STRIPES.map(([a, b, c, d, e, f, half]) => `  found = max(found, inStripe(flat_, vec2(${float(a)}, ${float(b)}), vec2(${float(c)}, ${float(d)}), vec2(${float(e)}, ${float(f)}), ${float(half)} * wider));`).join('\n')}
${WHISKERS.map(([x, y, size]) => `  found = max(found, 1.0 - length(flat_ - vec2(${float(x)}, ${float(y)})) / ${float(size)});`).join('\n')}
  return smoothstep(0.0, 0.3, found + 0.45 * ragged);
}

/** How much of the pattern's colour is on a place, 0 to 1. */
float patternAt(vec3 place, vec3 at, Limb limb) {
  float amount = patterned.a;
  if (amount <= 0.0) return 0.0;
  int kind = int(patternForm.x + 0.5);
  float size = patternForm.y;
  float upper = upperSide(at, limb);
  // Alike on both sides, but never quite.
  vec3 bent = at + 0.11 * (vec3(noise(place * 2.1 + 4.0), noise(place * 2.1 + 24.0), noise(place * 2.1 + 44.0)) - 0.5);
  float ragged = noise(place * 34.0) - 0.5;
  if (kind == 1) {
    float along = alongBody(at, limb) / (0.52 * size);
    along += 1.05 * (noise(bent * 1.35 / size + 3.0) - 0.5) + 0.5 * (noise(bent * 3.4 / size + 13.0) - 0.5);
    float from = abs(fract(along) - 0.5) * 2.0;
    float row = floor(along);
    // The face has its own.
    float around = 0.9 * atan(at.x, at.z - 0.55);
    float face = smoothstep(1.42, 1.14, around) * smoothstep(6.16, 6.36, at.y) * smoothstep(8.3, 8.08, at.y) * step(0.2, at.z);
    // They thin out to points round the sides, some sooner than others, and break here and there.
    float wide = 0.6 * (1.0 - face) * smoothstep(0.12, 0.85, upper + 0.45 * (noise(vec3(row * 3.7, bent.z * 1.3 / size, bent.x * 0.8 / size)) - 0.5)) * smoothstep(0.2, 0.42, noise(bent * 2.1 / size + row * 5.0));
    float ring = smoothstep(wide + 0.05, wide - 0.05, from + 0.1 * ragged) * step(0.04, wide);
    vec3 wavy = at + 0.05 * (vec3(noise(place * 5.0 + 4.0), noise(place * 5.0 + 24.0), noise(place * 5.0 + 44.0)) - 0.5) + 0.05 * (vec3(noise(place * 1.7 + 14.0), noise(place * 1.7 + 34.0), noise(place * 1.7 + 54.0)) - 0.5);
    return amount * (face > 0.0 ? max(ring, face * faceStripes(vec3(abs(wavy.x), wavy.yz), mix(1.0, 1.9, clamp((size - 0.45) / 1.35, 0.0, 1.0)), ragged)) : ring);
  }
  // Smaller on the face and the hands.
  vec3 q = finerSpace(bent, 1.1, 1.0) / size;
  if (kind == 2 || kind == 3) {
    vec3 found = spots(q / (kind == 2 ? 0.34 : 0.5) + 7.0);
    // Small round the eyes and brows, and none on the nose or beside the mouth.
    float much = mix(0.3, 1.0, upper) * (1.0 - 0.45 * oval(at, vec3(0.0, 7.45, 1.5), vec3(0.75, 0.55, 0.7)));
    much *= 1.0 - max(oval(at, vec3(0.0, 7.05, 1.7), vec3(0.3, 0.5, 0.5)), oval(at, vec3(0.0, 6.62, 1.6), vec3(0.62, 0.42, 0.6)));
    float shape = found.x + 0.16 * (noise(q * 6.0 + 60.0) - 0.5) + 0.05 * ragged;
    float large = mix(0.27, 0.45, found.z) * much;
    if (kind == 2) return amount * smoothstep(large + 0.03, large - 0.03, shape) * smoothstep(0.22, 0.34, much);
    // Broken rings, a little darker within.
    float ring = smoothstep(0.13, 0.08, abs(shape - large * 0.82));
    ring *= smoothstep(0.32, 0.42, noise(q * 5.0 + found.z * 40.0));
    return amount * max(ring, 0.28 * smoothstep(large, large - 0.1, shape)) * smoothstep(0.3, 0.45, much);
  }
  if (kind == 4) return amount * smoothstep(0.012, -0.012, 0.52 - clouds(finerSpace(place, 0.8, 0.4) * 0.8 / size + 57.0) + 0.02 * ragged);
  if (kind == 5) {
    // Dark ones over paler ones, neither with a hard edge.
    float broad = 0.68 * clouds(q * 1.5 + 71.0) + 0.32 * clouds(q * 5.0 + 11.0) + 0.09 * (upper - 0.5) + 0.03 * ragged;
    float second = 0.6 * clouds(q * 2.6 + 131.0) + 0.4 * clouds(q * 8.0 + 51.0) + 0.09 * (upper - 0.5);
    return amount * max(smoothstep(0.49, 0.56, broad), 0.5 * smoothstep(0.5, 0.58, second));
  }
  // Cracks wander, and finer ones run between them.
  vec3 wander = q + 0.16 * (vec3(noise(q * 3.6 + 5.0), noise(q * 3.6 + 25.0), noise(q * 3.6 + 45.0)) - 0.5) + 0.05 * (vec3(noise(q * 13.0), noise(q * 13.0 + 20.0), noise(q * 13.0 + 40.0)) - 0.5);
  vec3 cell = spots(wander * 1.9 + 19.0);
  float line = smoothstep(0.07, 0.015, (cell.y - cell.x) / mix(0.5, 1.9, noise(q * 1.9 + 90.0)));
  vec3 lesser = spots(wander * 5.2 + 49.0);
  line = max(line, 0.75 * smoothstep(0.075, 0.02, (lesser.y - lesser.x)) * smoothstep(0.5, 0.64, noise(q * 1.7 + 130.0)));
  return amount * line;
}
`;

/** What the eyes' shader is told of eyes no person has. */
export const pupilValues = ({ pupil, wide, iris }: Pick<FantasyEyes, 'pupil' | 'wide' | 'iris'>): Record<string, number> => ({
  pupilKind: PUPILS.findIndex(({ id }) => id === pupil), wide, irisGrown: 1 + 1.15 * iris,
});

const kindOf = (pupil: Pupil): number => PUPILS.findIndex(({ id }) => id === pupil);

/** How far a place on the iris (its rim at 1, down positive) is outside the pupil's edge; below 0 inside it. */
export const PUPIL_SHAPES = /* glsl */ `
/** Which of PUPILS it is, and how wide it stands open, 0 to 1. */
uniform float pupilKind;
uniform float wide;
float barOff(vec2 at, vec2 half_, float round_) {
  vec2 past = abs(at) - half_ + round_;
  return length(max(past, 0.0)) + min(max(past.x, past.y), 0.0) - round_;
}
float outsidePupil(vec2 at) {
  int kind = int(pupilKind + 0.5);
  float away = length(at);
  if (kind == ${kindOf('slit')}) {
    // Two arcs that meet above and below.
    float tall = 0.86;
    float half_ = mix(0.05, 0.6, wide);
    float radius = (tall * tall + half_ * half_) / (2.0 * half_);
    return length(vec2(abs(at.x) + radius - half_, at.y)) - radius;
  }
  if (kind == ${kindOf('bar')}) {
    float tall = mix(0.05, 0.36, wide);
    return barOff(at + vec2(0.0, 0.05 * at.x * at.x), vec2(0.54, tall), min(tall, 0.14));
  }
  if (kind == ${kindOf('cross')}) {
    float thin = mix(0.05, 0.24, wide);
    return min(barOff(at, vec2(0.62, thin), thin * 0.6), barOff(at, vec2(thin, 0.62), thin * 0.6));
  }
  if (kind == ${kindOf('star')}) {
    float turn = atan(at.x, -at.y);
    float fifth = 6.2831853 / 5.0;
    float to = abs(mod(turn + fifth * 0.5, fifth) - fifth * 0.5);
    float reach = mix(0.26, 0.85, wide);
    // The straight side from each point to the notch beside it.
    vec2 on = away * vec2(cos(to), sin(to));
    vec2 tip = vec2(reach, 0.0);
    vec2 notch = reach * 0.42 * vec2(cos(fifth * 0.5), sin(fifth * 0.5));
    vec2 side = normalize(notch - tip);
    return dot(on - tip, vec2(side.y, -side.x));
  }
  if (kind == ${kindOf('heart')}) {
    vec2 on = vec2(abs(at.x), -at.y) / mix(0.32, 0.95, wide) + vec2(0.0, 0.52);
    float off = on.x + on.y > 1.0
      ? length(on - vec2(0.25, 0.75)) - 0.35355
      : sqrt(min(dot(on - vec2(0.0, 1.0), on - vec2(0.0, 1.0)), dot(on - 0.5 * max(on.x + on.y, 0.0), on - 0.5 * max(on.x + on.y, 0.0)))) * sign(on.x - on.y);
    return off * mix(0.32, 0.95, wide);
  }
  if (kind == ${kindOf('none')}) return away + 0.2;
  return away - mix(0.12, 0.75, wide);
}
`;
