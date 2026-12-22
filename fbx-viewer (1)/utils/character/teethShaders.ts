import { GUM_CODES, SWATCH, SWATCHES } from './dentistry';
import { EDGE_CLIMBS, RECEDES, pointHeight } from './gums';
import { HEAD, TOOLS } from './skinShaders';
import { TEETH, breakOf, toothChance, wornTo, type TeethLook, type ToothWork } from './teeth';

/**
 * What the teeth's pictures are painted with, each tooth by where on it a place is: across it (-1 towards the middle of
 * the mouth, 1 away from it), up from its root (0 to 1) and out towards the lips (-1 to 1). Gums are painted by their
 * place in millimetres and how deep below their edge it is. The strip at the foot holds the plain colours of stones, bands and wires (see SWATCHES).
 */

/** How each kind of work is told to the shader. */
const WORK_CODES: Readonly<Record<ToothWork, number>> = { gold: 1, silver: 2, rose: 3, frame: 4, filled: 5, goldFilled: 6, rotten: 7, chipped: 8, broken: 9, black: 10, missing: 0 };

/** Never reached by a place on a tooth: for a line nothing is above. */
const NO_LINE = 9;

export interface TeethValues {
  /** For each tooth: its work, how far up the gum ends, and the line it is broken along. */
  toothWork: Float32Array;
  /** For each tooth: the line it is worn to, a number of its own, whether stones cover it, and how high the gum rises beside it. */
  toothOwn: Float32Array;
  receding: number;
  sore: number;
}

export const teethValues = (look: TeethLook, gumLines: readonly number[]): TeethValues => {
  const toothWork = new Float32Array(TEETH.length * 4);
  const toothOwn = new Float32Array(TEETH.length * 4);
  TEETH.forEach(({ id, number }, tooth) => {
    const care = look.care[id];
    const broken = breakOf(look, tooth);
    toothWork.set([care?.work ? WORK_CODES[care.work] : 0, gumLines[tooth], broken?.from ?? NO_LINE, broken?.slope ?? 0], tooth * 4);
    toothOwn.set([look.worn ? wornTo(look, tooth) : NO_LINE, toothChance(look, tooth, 30), care?.gem?.cut === 'studded' ? 1 : 0, pointHeight(number)], tooth * 4);
  });
  return { toothWork, toothOwn, receding: look.receding, sore: look.sore };
};

/** What each picture of the teeth is painted from: one whose key has not changed is not painted again. */
export const teethPictureKey = (look: TeethLook, picture: 'colour' | 'normal' | 'surface'): string => {
  const work = TEETH.map(({ id }) => (look.care[id] ? `${look.care[id].work ?? ''}${look.care[id].gem?.cut === 'studded' ? '*' : ''}` : '')).join();
  const shared = [look.seed, look.worn, look.stains, look.receding, look.sore, work];
  if (picture !== 'colour') return JSON.stringify(shared);
  return JSON.stringify([...shared, look.colour, look.gums, look.stains, look.braces, TEETH.map(({ id }) => `${look.care[id]?.gem?.colour ?? ''}${look.care[id]?.colour ?? ''}`)]);
};

const TOOTH = /* glsl */ `
#define GUM_EDGE ${GUM_CODES.edge}.0
#define GUM_DEEP ${GUM_CODES.deep}.0
#define GUM_DEPTH ${(GUM_CODES.depth * 100).toFixed(1)}
#define RECEDES ${RECEDES.toFixed(3)}
uniform vec4 toothWork[32];
uniform vec4 toothOwn[32];
uniform float seed;
uniform float receding;
uniform float sore;

int tooth;
vec3 on;
bool isTooth;
/** Its number from the middle of the mouth, 1 to 8. */
float number;
float work;
/** How far up the part of it that shows: 0 at the gum of a sound mouth, 1 at the edge it bites with. */
float shows;
/** How far above the edge of the gum as it is now, in millimetres; and on the gums how far below it. */
float above;
float below;
vec4 own;

void readTooth(vec3 place, float which) {
  on = place;
  tooth = int(which * 255.0 + 0.5);
  isTooth = tooth < 32;
  if (!isTooth) {
    float code = clamp((which * 255.0 - GUM_EDGE) / (GUM_DEEP - GUM_EDGE), 0.0, 1.0);
    below = code * code * GUM_DEPTH;
    return;
  }
  int across = tooth % 16;
  number = float(across < 8 ? 8 - across : across - 7);
  work = toothWork[tooth].x;
  shows = (on.y - toothWork[tooth].y) / (1.0 - toothWork[tooth].y);
  own = toothOwn[tooth];
  // The edge of the gum runs up between teeth (as gums.ts has it), and down where it has drawn back.
  float aside = abs(on.x) / max(0.001, length(on.xz));
  float edge = own.w * (1.0 - 0.55 * receding) * pow(aside, ${EDGE_CLIMBS.toFixed(2)}) - RECEDES * receding * (1.0 - 0.35 * aside * aside);
  above = (shows - edge) * 8.5;
}
/** A place on this tooth in millimetres, near enough, moved so that no two teeth are alike. */
vec3 millimetres() { return on * vec3(3.6, 11.0, 3.4); }
vec3 ownPlace() { return millimetres() + vec3(float(tooth) * 23.0, seed * 7.0, 5.0); }
bool worked(float code) { return abs(work - code) < 0.5; }

/** How far past its break a place is: over 0 where the tooth has broken away. */
float broken() {
  vec2 line = toothWork[tooth].zw;
  return on.y - (line.x + line.y * on.x + 0.025 * sin(on.x * 7.0 + on.z * 5.0 + float(tooth)));
}
/** 1 on what a tooth bites with, 0 down its sides: up its picture a side goes up the tooth, and its top goes in to the middle. */
float biting() {
  vec3 step = dFdy(on) * vec3(3.6, 11.0, 3.4);
  return smoothstep(1.2, 2.4, length(step.xz) / max(0.00001, abs(step.y)));
}
/** 1 where biting has worn through to the yellower inside. */
float wornThrough() { return smoothstep(-0.07, -0.045, on.y - own.x) * biting(); }
/** 1 down the sides that face the teeth beside it, but for the slopes of a point. */
float beside() { return smoothstep(0.7, 1.0, abs(on.x)) * smoothstep(0.75, 0.2, on.z) * (abs(number - 3.0) < 0.5 ? smoothstep(0.66, 0.5, on.y) : 1.0); }
/** The side a tooth bites with, on teeth that have one: 1 on it, 0 down the sides. */
float chewing() { return number > 3.5 ? smoothstep(0.7, 0.8, on.y) * smoothstep(1.02, 0.8, max(abs(on.x), abs(on.z))) : 0.0; }
/** The grooves of a chewing side, 1 at their deepest. */
float grooves() {
  float bend = 0.12 * sin(on.x * 5.0 + float(tooth)) + 0.06 * sin(on.z * 9.0 + own.y * 6.0);
  float along = exp(-pow((on.z - bend) / 0.07, 2.0)) * smoothstep(0.75, 0.6, abs(on.x));
  float over = exp(-pow((on.x - 0.1 - bend) / 0.06, 2.0)) * smoothstep(0.85, 0.7, abs(on.z));
  float back = exp(-pow((on.x + 0.42 + bend * 0.6) / 0.05, 2.0)) * smoothstep(0.7, 0.5, abs(on.z));
  return chewing() * max(along, number > 5.5 ? max(over, 0.7 * back) : 0.0);
}
/** Decay: 1 in the holes it has eaten, falling to 0 around them. */
float decay() {
  if (!worked(7.0)) return 0.0;
  vec3 at = ownPlace();
  float nest = 0.24 * exp(-pow(shows / 0.3, 2.0)) + 0.2 * smoothstep(0.35, 1.0, abs(on.x)) + 0.18 * smoothstep(0.75, 1.0, on.y) + 0.35 * grooves();
  return smoothstep(0.6, 0.95, clouds(at * 0.5) + nest + 0.16 * (clouds(at * 2.3 + 9.0) - 0.5));
}
/** 1 where a filling is. */
float filling() {
  if (!worked(5.0) && !worked(6.0)) return 0.0;
  float wobble = 0.3 * (noise(ownPlace() * 0.9) - 0.5) + 0.1 * (noise(ownPlace() * 2.4) - 0.5);
  if (number > 3.5) {
    // Set in the chewing side, and down over the edge on the cheek's side.
    float top = smoothstep(0.03, -0.03, max(abs(on.x) - 0.62, abs(on.z) - 0.46) + wobble) * chewing();
    float over = smoothstep(0.03, -0.03, max(abs(on.x - 0.1) - 0.34, 0.42 - shows) + wobble) * step(0.0, on.z);
    return max(top, over);
  }
  vec2 away = (vec2(on.x, shows) - vec2(0.36, 0.66)) / vec2(0.5, 0.2);
  return smoothstep(1.06, 0.98, length(away) + wobble) * step(0.05, on.z);
}
/** 1 on the metal of a cap, a frame or what stones are set in. */
float capped() {
  if (worked(4.0)) {
    vec2 away = abs(vec2(on.x, shows - 0.5)) - vec2(0.38, 0.17);
    float opening = length(max(away, 0.0)) + min(max(away.x, away.y), 0.0) - 0.2;
    return on.z > 0.05 ? smoothstep(-0.015, 0.015, opening) : 1.0;
  }
  return work > 0.5 && work < 3.5 || worked(10.0) || own.z > 0.5 ? 1.0 : 0.0;
}
/** 1 where the root is bare, which has no enamel on it. */
float rooted() { return smoothstep(0.02, -0.04, shows + 0.02 * sin(on.x * 5.0 + float(tooth))); }
/** Hardened plaque: it sits on the neck of a tooth and in the corners beside the next. */
float crust(float much) {
  float wild = clouds(ownPlace() * vec3(1.3, 0.8, 1.3) + 17.0);
  float near = smoothstep(2.6, 0.2, above + 2.2 * (wild - 0.5)) + 0.35 * smoothstep(0.75, 1.0, abs(on.x));
  return smoothstep(0.55, 0.9, near * (0.35 + 0.9 * wild) * smoothstep(0.3, 1.0, much) * 1.5);
}
`;

const INPUTS = /* glsl */ `
in vec2 vUv;
in vec3 vPlace;
in float vOpenness;
out vec4 result;
`;

/** How far each place stands out, in millimetres (red). */
export const TEETH_RELIEF_FRAGMENT = /* glsl */ `${HEAD}${INPUTS}${TOOLS}${TOOTH}
uniform float stains;
void main() {
  readTooth(vPlace, vOpenness);
  float high;
  if (!isTooth) {
    // Firm gum is dimpled as the peel of an orange is; its edge and what lies deeper are smooth, and swollen gum loses its dimples.
    float firm = smoothstep(0.7, 1.6, below) * smoothstep(6.5, 4.5, below) * (1.0 - 0.8 * sore);
    high = 0.03 * firm * smoothstep(0.15, 0.7, spots(on * 1.9).x) + 0.12 * clouds(on * 0.5) - 0.05 * exp(-pow((below - 1.1) / 0.35, 2.0)) * (1.0 - sore);
  } else {
    vec3 at = ownPlace();
    float metal = capped();
    float set = filling();
    // Front teeth grow of three lobes with shallow grooves between them, and every tooth in fine rings, plainest by the gum.
    float front = smoothstep(0.1, 0.5, on.z) * (number < 3.5 ? 1.0 : 0.35);
    float lobes = -0.085 * front * smoothstep(0.1, 0.5, shows) * (exp(-pow((on.x - 0.34 - 0.05 * own.y) / 0.13, 2.0)) + exp(-pow((on.x + 0.32) / 0.13, 2.0)));
    float rings = 0.0022 * sin(on.y * 170.0 + 9.0 * clouds(at * 0.6) + own.y * 6.0) * smoothstep(0.6, 0.15, shows) * smoothstep(0.35, 0.7, clouds(at * 0.7 + 40.0));
    float enamel = 0.05 * clouds(at * vec3(0.8, 0.22, 0.8)) + 0.012 * clouds(at * vec3(3.2, 1.1, 3.2)) + lobes + rings - 0.32 * grooves();
    enamel = mix(enamel, -0.05 + 0.05 * clouds(at * 1.4), smoothstep(0.05, -0.12, shows));
    float bare = smoothstep(-0.01, 0.01, broken());
    enamel += bare * 0.3 * clouds(at * 1.7) - 0.12 * wornThrough();
    enamel -= decay() * (0.55 + 0.35 * clouds(at * 2.0));
    enamel += 0.22 * crust(stains) * (0.6 + 0.8 * clouds(at * 3.0));
    high = mix(enamel, -0.05 + 0.03 * clouds(at * 1.5), set);
    high -= 0.12 * set * (1.0 - set) * 4.0;
    high = mix(high, 0.16 - 0.1 * grooves() + 0.02 * clouds(at * 0.9), metal);
  }
  result = vec4(high, 0.0, 0.0, 1.0);
}`;

/** The ways the relief faces. */
export const TEETH_NORMAL_FRAGMENT = /* glsl */ `${HEAD}${INPUTS}${TOOLS}${TOOTH}
uniform sampler2D relief;
float heightAt(ivec2 at) { return texelFetch(relief, clamp(at, ivec2(0), textureSize(relief, 0) - 1), 0).r; }
void main() {
  readTooth(vPlace, vOpenness);
  vec3 mm = isTooth ? millimetres() : on;
  float across = max(length(dFdx(mm)), 0.02);
  float upward = max(length(dFdy(mm)), 0.02);
  ivec2 at = ivec2(vUv * vec2(textureSize(relief, 0)));
  vec2 slope = vec2(
    (heightAt(at + ivec2(1, 0)) - heightAt(at - ivec2(1, 0))) / (2.0 * across),
    (heightAt(at - ivec2(0, 1)) - heightAt(at + ivec2(0, 1))) / (2.0 * upward)
  );
  slope *= 0.9 / max(0.9, length(slope));
  result = vec4(normalize(vec3(-slope, 1.0)) * 0.5 + 0.5, 1.0);
}`;

/** The metals as they mirror light, in linear light. */
const METALS = /* glsl */ `
const vec3 GOLD = vec3(0.98, 0.62, 0.2);
const vec3 SILVER = vec3(0.86, 0.87, 0.88);
const vec3 ROSE = vec3(0.93, 0.5, 0.36);
const vec3 AMALGAM = vec3(0.4, 0.41, 0.43);
const vec3 BLACK = vec3(0.075, 0.078, 0.088);
/** Polished metal shows what is before it, and before a mouth there is often nothing: some of its colour is its own. */
const float METAL_SHARE = 0.86;
`;

export const TEETH_COLOUR_FRAGMENT = /* glsl */ `${HEAD}${INPUTS}${TOOLS}${TOOTH}${METALS}
uniform vec3 enamelColour;
uniform vec3 gumColour;
uniform float stains;
/** Each tooth's own colour in linear light, and whether it has one. */
uniform vec4 toothTint[32];
vec3 enamel;

vec3 gums() {
  float blotch = clouds(on * 0.35);
  // Brown gums are pink ones with brown lying over them: in patches on the firm gum beside the teeth, and hardly at all deeper.
  float brown = smoothstep(0.17, 0.05, lightOf(gumColour));
  float patches = smoothstep(0.22, 0.72, clouds(on * vec3(0.45, 0.3, 0.45) + 83.0) + 0.3 * brown - 0.12 * smoothstep(1.0, 0.0, below));
  vec3 flesh = mix(gumColour, vec3(0.36, 0.125, 0.12), brown * mix(0.78, 0.3, patches * smoothstep(6.0, 3.6, below)));
  float light = lightOf(flesh);
  // Firm gum is the palest. Deeper, where it is thin and loose, blood shows through it, and its very edge is a little redder.
  float loose = smoothstep(4.2, 7.0, below + 2.0 * (clouds(on * 0.6 + 7.0) - 0.5));
  float edge = smoothstep(1.4, 0.2, below);
  vec3 firm = mix(flesh, vec3(light) * vec3(1.35, 0.98, 0.92), 0.22) * (0.96 + 0.26 * blotch);
  vec3 colour = mix(firm, flesh * vec3(0.84, 0.5, 0.5) * (0.9 + 0.3 * blotch), loose);
  colour = mix(colour, flesh * vec3(0.98, 0.76, 0.76), 0.55 * edge);
  float veins = pow(1.0 - abs(2.0 * clouds(on * vec3(0.8, 0.35, 0.8) + 31.0) - 1.0), 9.0);
  colour = mix(colour, colour * vec3(0.92, 0.5, 0.55), (0.1 + 0.4 * loose) * veins);
  colour = mix(colour, colour * vec3(1.07, 1.12, 1.1), 0.35 * (1.0 - loose) * (1.0 - edge) * smoothstep(0.3, 0.75, spots(on * 1.9).x));
  // Sore gums are dark red and swollen from the edge down, in patches.
  float raw = min(1.0, 1.4 * sore) * smoothstep(0.8 + 2.4 * sore, 0.0, below + 2.6 * (clouds(on * 0.8 + 61.0) - 0.5));
  colour = mix(colour, vec3(0.5, 0.055, 0.065) * (0.4 + 1.5 * light), 0.8 * raw);
  // The gum's edge lies in the shade of the tooth it hugs.
  return colour * mix(0.74, 1.0, smoothstep(0.0, 0.42, below));
}
vec3 natural() {
  vec3 at = ownPlace();
  float fair = lightOf(enamel);
  // Each tooth is a shade of its own, canines the deepest.
  vec3 colour = enamel * vec3(1.06, 1.01, 0.965) * (1.0 + 0.1 * own.y);
  vec3 deep = colour * vec3(0.98, 0.79, 0.54);
  colour = mix(colour, deep, abs(number - 3.0) < 0.5 ? 0.26 : number > 3.5 ? 0.13 : 0.0);
  // The yellower inside shows through where the enamel is thin by the gum.
  colour = mix(colour, deep, 0.62 * smoothstep(0.5, -0.05, shows + 0.12 * (clouds(at * 0.5 + 12.0) - 0.5)));
  // Towards the edge there is no inside: light goes through between its last fingers, and the edge itself catches it again.
  if (number < 3.5) {
    float fingers = 0.5 + 0.5 * cos(on.x * 8.4 + 0.5 + 1.4 * (clouds(at * 0.7 + 23.0) - 0.5));
    float clear = smoothstep(0.7 + 0.13 * fingers, 0.95, shows) * smoothstep(0.24, 0.6, fair);
    colour = mix(colour, vec3(0.42, 0.52, 0.62) * fair * 1.04, 0.46 * clear);
    colour = mix(colour, enamel * vec3(1.04, 1.0, 0.94), 0.55 * smoothstep(0.965, 0.995, on.y));
    float sides = smoothstep(0.62, 0.95, abs(on.x)) * smoothstep(0.25, 0.7, shows) * smoothstep(0.24, 0.6, fair);
    colour = mix(colour, vec3(0.46, 0.54, 0.6) * fair, 0.3 * sides);
  }
  colour *= 0.93 + 0.14 * clouds(at * vec3(0.9, 0.25, 0.9));
  // Milky flecks and bands, and fine cracks that take up colour with the years.
  colour = mix(colour, min(vec3(1.0), enamel * 1.12 + 0.02), 0.34 * smoothstep(0.6, 0.8, clouds(at * vec3(0.8, 1.3, 0.8) + 50.0)));
  float strays = 0.3 * (clouds(vec3(at.y * 0.3, float(tooth) * 3.0, seed)) - 0.5) + 0.05 * (noise(vec3(at.y * 1.6, float(tooth), seed)) - 0.5);
  float crack = max(smoothstep(0.022, 0.004, abs(on.x - (1.3 * own.y - 0.65) - strays)), 0.7 * smoothstep(0.018, 0.004, abs(on.x - (1.3 * fract(own.y * 7.3) - 0.65) + strays * 0.8)));
  crack *= step(0.1, on.z) * smoothstep(0.1, 0.45, shows) * smoothstep(0.35, 0.6, clouds(at * 0.45 + 90.0));
  colour = mix(colour, colour * vec3(0.74, 0.6, 0.42), crack * (0.12 + 0.6 * max(stains, own.x < 2.0 ? 1.0 - own.x : 0.0)));
  // A bare root is dull and yellow-brown.
  vec3 root = mix(enamel, vec3(fair), 0.15) * vec3(0.84, 0.64, 0.38) * (0.8 + 0.35 * clouds(at * vec3(1.4, 0.5, 1.4)));
  colour = mix(colour, root, 0.92 * rooted());
  // Stains gather by the gum, between teeth and in the grooves.
  float held = 0.75 * smoothstep(3.2, -0.2, above + 1.2 * (clouds(at * 1.1) - 0.5)) + 0.6 * smoothstep(0.55, 1.0, abs(on.x)) + 0.4 * smoothstep(0.48, 0.75, clouds(at * vec3(0.7, 0.4, 0.7) + 80.0)) + 0.06;
  colour = mix(colour, colour * vec3(0.92, 0.74, 0.52), 0.5 * stains);
  colour = mix(colour, vec3(0.15, 0.075, 0.028) * (0.45 + 0.55 * fair), min(0.8, 0.85 * stains * held));
  colour = mix(colour, vec3(0.5, 0.38, 0.17) * (0.55 + 0.6 * clouds(at * 2.2)) * (0.5 + 0.6 * fair), 0.85 * crust(stains));
  colour = mix(colour, colour * vec3(0.3, 0.2, 0.12), (0.4 + 0.5 * stains) * grooves());
  colour = mix(colour, enamel * vec3(0.74, 0.5, 0.24), 0.8 * wornThrough());
  float rot = decay();
  if (worked(7.0)) {
    // A dying tooth is dull and brown all over, darker towards the holes, and black in them.
    colour = mix(colour, vec3(0.2, 0.125, 0.045) * (0.45 + 0.9 * clouds(at * 0.7)), 0.8 + 0.2 * smoothstep(0.35, 0.6, clouds(at * 0.8 + 3.0)));
    colour = mix(colour, vec3(0.1, 0.045, 0.014), smoothstep(0.0, 0.5, rot) * (0.8 + 0.2 * clouds(at * 3.0)));
    colour = mix(colour, vec3(0.012, 0.007, 0.004), smoothstep(0.55, 0.95, rot));
  }
  float bare = smoothstep(-0.01, 0.01, broken());
  if (bare > 0.0) {
    vec3 inside = enamel * vec3(0.84, 0.62, 0.34) * (0.8 + 0.3 * clouds(at * 1.8));
    // From the rim in: enamel, the yellower inside, and what is left of the nerve.
    float line = on.y - broken();
    float inward = 0.55 * clamp((on.y - line) / max(0.05, 1.0 - line), 0.0, 1.0) + 0.45 * (1.0 - max(abs(on.x), abs(on.z)));
    inside = mix(enamel * 0.98, inside, smoothstep(0.08, 0.24, inward));
    if (worked(9.0)) inside = mix(inside, vec3(0.16, 0.03, 0.02), smoothstep(0.78, 0.92, inward));
    colour = mix(colour, inside, bare);
  }
  return colour;
}
void main() {
  readTooth(vPlace, vOpenness);
  if (!isTooth) {
    result = vec4(toSrgb(gums()), 1.0);
    return;
  }
  enamel = toothTint[tooth].a > 0.5 ? toothTint[tooth].rgb : enamelColour;
  vec3 colour = natural();
  float set = filling();
  if (set > 0.0) {
    vec3 filled = worked(6.0) ? GOLD : AMALGAM * (0.8 + 0.4 * clouds(ownPlace() * 1.4));
    colour = mix(colour, colour * vec3(0.32, 0.26, 0.22), smoothstep(0.0, 0.5, set));
    colour = mix(colour, filled, smoothstep(0.5, 1.0, set));
  }
  // What light there is between teeth has bounced off both, and by the gum off the gum.
  float between = 1.0 - 0.45 * beside();
  float neck = smoothstep(-0.15, 0.75, above);
  colour *= between * mix(vec3(0.7, 0.53, 0.49), vec3(1.0), neck) * mix(vec3(1.0, 0.93, 0.915), vec3(1.0), smoothstep(0.3, 3.0, above));
  float metal = capped();
  if (metal > 0.0) {
    vec3 cap = worked(2.0) || (own.z > 0.5 && !worked(1.0) && !worked(3.0) && !worked(4.0) && !worked(10.0)) ? SILVER : worked(3.0) ? ROSE : worked(10.0) ? BLACK : GOLD;
    cap *= mix(0.5, 1.0, neck) * mix(0.7, 1.0, between);
    cap *= 1.0 - 0.5 * grooves();
    if (worked(4.0) && on.z > 0.05) colour *= mix(1.0, 0.45, smoothstep(0.0, 0.5, metal));
    colour = mix(colour, cap, smoothstep(0.4, 0.8, metal));
  }
  result = vec4(toSrgb(colour), 1.0);
}`;

/** As glTF packs it: red is how much light from all round reaches a place, green how rough it is, blue whether it is metal. */
export const TEETH_SURFACE_FRAGMENT = /* glsl */ `${HEAD}${INPUTS}${TOOLS}${TOOTH}${METALS}
uniform float stains;
void main() {
  readTooth(vPlace, vOpenness);
  if (!isTooth) {
    result = vec4(mix(0.6, 1.0, smoothstep(0.0, 0.7, below)), 0.3 + 0.14 * clouds(on * 0.9) - 0.1 * sore, 0.0, 1.0);
    return;
  }
  vec3 at = ownPlace();
  float rough = 0.2 + 0.12 * clouds(at * 1.2);
  rough = mix(rough, 0.5, max(rooted(), 0.9 * crust(stains)));
  rough = mix(rough, 0.55, smoothstep(-0.01, 0.01, broken()));
  rough = mix(rough, 0.45, wornThrough());
  float rot = decay();
  if (worked(7.0)) rough = mix(0.5, 0.85, rot);
  float set = smoothstep(0.4, 0.8, filling());
  float metal = smoothstep(0.4, 0.8, capped());
  rough = mix(rough, worked(6.0) ? 0.2 : 0.36, set);
  rough = mix(rough, 0.29 + 0.08 * clouds(at * 0.9), metal);
  float open = mix(0.55, 1.0, smoothstep(-0.2, 1.1, above)) * (1.0 - 0.45 * beside());
  result = vec4(open, rough, METAL_SHARE * max(set, metal), 1.0);
}`;

/** What is behind the teeth in their pictures: the plain colours along the foot, and gum above them. */
export const SWATCHES_FRAGMENT = /* glsl */ `${HEAD}
in vec2 vUv;
out vec4 result;
/** 0 for the colour, 1 for the normal and 2 for the surface. */
uniform float kind;
uniform vec3 gumColour;
uniform vec3 bandColour;
/** Each tooth's stone: its colour in linear light, and whether it has one. */
uniform vec4 gemColours[32];
${TOOLS}${METALS}
void main() {
  vec2 cell = vec2(vUv.x * ${SWATCHES.columns}.0, (vUv.y - ${SWATCHES.top}) / (1.0 - ${SWATCHES.top}) * ${SWATCHES.rows}.0);
  bool swatch = cell.y >= 0.0;
  int which = int(floor(cell.x)) + int(floor(max(cell.y, 0.0))) * ${SWATCHES.columns};
  vec2 within = fract(cell);
  bool gem = swatch && which >= ${SWATCH.gems} && which < ${SWATCH.gems + TEETH.length};
  if (kind > 1.5) {
    result = !swatch ? vec4(1.0, 0.4, 0.0, 1.0) : gem ? vec4(1.0, 0.08, 0.15, 1.0) : which == ${SWATCH.band} ? vec4(1.0, 0.35, 0.0, 1.0) : vec4(1.0, 0.3, METAL_SHARE, 1.0);
    return;
  }
  if (kind > 0.5) {
    result = vec4(0.5, 0.5, 1.0, 1.0);
    return;
  }
  vec3 colour = gumColour;
  if (gem) {
    vec3 stone = gemColours[which - ${SWATCH.gems}].rgb;
    // A facet is dark or bright by what it throws back, and splits the light a little: each takes its own place in here.
    float bright = mix(0.14, 1.25, within.x * within.x);
    vec3 fire = 0.5 + 0.5 * cos(6.2832 * (within.y + vec3(0.0, 0.33, 0.67)));
    colour = (stone + 0.03) * bright * mix(vec3(1.0), 0.6 + 0.8 * fire, 0.4) + 0.2 * smoothstep(0.7, 0.8, within.x);
  } else if (swatch) {
    colour = which == ${SWATCH.gold} ? GOLD : which == ${SWATCH.rose} ? ROSE : which == ${SWATCH.band} ? bandColour : which == ${SWATCH.steel} ? SILVER * 0.8 : which == ${SWATCH.black} ? BLACK : SILVER;
  }
  result = vec4(toSrgb(colour), 1.0);
}`;
