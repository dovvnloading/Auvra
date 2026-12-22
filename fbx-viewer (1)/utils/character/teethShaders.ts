import { SWATCH, SWATCHES } from './dentistry';
import { HEAD, TOOLS } from './skinShaders';
import { TEETH, breakOf, toothChance, wornTo, type TeethLook, type ToothWork } from './teeth';

/**
 * What the teeth's pictures are painted with, each tooth by where on it a place is: across it (-1 towards the middle of
 * the mouth, 1 away from it), up from its root (0 to 1) and out towards the lips (-1 to 1). Gums are painted by their
 * place in millimetres. The strip at the foot holds the plain colours of stones, bands and wires (see SWATCHES).
 */

/** How each kind of work is told to the shader. */
const WORK_CODES: Readonly<Record<ToothWork, number>> = { gold: 1, silver: 2, rose: 3, frame: 4, filled: 5, goldFilled: 6, rotten: 7, chipped: 8, broken: 9, missing: 0 };

/** Never reached by a place on a tooth: for a line nothing is above. */
const NO_LINE = 9;

export interface TeethValues {
  /** For each tooth: its work, how far up the gum ends, and the line it is broken along. */
  toothWork: Float32Array;
  /** For each tooth: the line it is worn to, a number of its own, whether stones cover it, and which way it lies from the middle. */
  toothOwn: Float32Array;
}

export const teethValues = (look: TeethLook, gumLines: readonly number[]): TeethValues => {
  const toothWork = new Float32Array(TEETH.length * 4);
  const toothOwn = new Float32Array(TEETH.length * 4);
  TEETH.forEach(({ id }, tooth) => {
    const care = look.care[id];
    const broken = breakOf(look, tooth);
    toothWork.set([care?.work ? WORK_CODES[care.work] : 0, gumLines[tooth], broken?.from ?? NO_LINE, broken?.slope ?? 0], tooth * 4);
    toothOwn.set([look.worn ? wornTo(look, tooth) : NO_LINE, toothChance(look, tooth, 30), care?.gem?.cut === 'studded' ? 1 : 0, 0], tooth * 4);
  });
  return { toothWork, toothOwn };
};

/** What each picture of the teeth is painted from: one whose key has not changed is not painted again. */
export const teethPictureKey = (look: TeethLook, picture: 'colour' | 'normal' | 'surface'): string => {
  const work = TEETH.map(({ id }) => (look.care[id] ? `${look.care[id].work ?? ''}${look.care[id].gem?.cut === 'studded' ? '*' : ''}` : '')).join();
  const shared = [look.seed, look.worn, work];
  if (picture !== 'colour') return JSON.stringify(shared);
  return JSON.stringify([...shared, look.colour, look.gums, look.stains, look.braces, TEETH.map(({ id }) => look.care[id]?.gem?.colour ?? '')]);
};

const TOOTH = /* glsl */ `
uniform vec4 toothWork[32];
uniform vec4 toothOwn[32];
uniform float seed;

int tooth;
vec3 on;
bool isTooth;
/** Its number from the middle of the mouth, 1 to 8. */
float number;
float work;
/** How far up the part of it that shows: 0 at the gum, 1 at the edge it bites with. */
float shows;
vec4 own;

void readTooth(vec3 place, float which) {
  on = place;
  tooth = int(which * 255.0 + 0.5);
  isTooth = tooth < 32;
  if (!isTooth) return;
  int across = tooth % 16;
  number = float(across < 8 ? 8 - across : across - 7);
  work = toothWork[tooth].x;
  shows = (on.y - toothWork[tooth].y) / (1.0 - toothWork[tooth].y);
  own = toothOwn[tooth];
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
/** 1 where biting has worn through to the yellower inside. */
float wornThrough() { return smoothstep(-0.07, -0.045, on.y - own.x) * smoothstep(0.95, 0.55, length(on.xz)); }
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
  return work > 0.5 && work < 3.5 || own.z > 0.5 ? 1.0 : 0.0;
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
void main() {
  readTooth(vPlace, vOpenness);
  float high;
  if (!isTooth) {
    // Gums are dimpled as the peel of an orange is.
    high = 0.018 * smoothstep(0.2, 0.75, spots(on * 1.7).x) + 0.16 * clouds(on * 0.5);
  } else {
    vec3 at = ownPlace();
    float metal = capped();
    float set = filling();
    // The lobes down a tooth, and grooves where it chews.
    float enamel = 0.07 * clouds(at * vec3(0.8, 0.22, 0.8)) - 0.32 * grooves();
    float bare = smoothstep(-0.01, 0.01, broken());
    enamel += bare * 0.3 * clouds(at * 1.7) - 0.12 * wornThrough();
    enamel -= decay() * (0.55 + 0.35 * clouds(at * 2.0));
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
/** Polished metal shows what is before it, and before a mouth there is often nothing: some of its colour is its own. */
const float METAL_SHARE = 0.72;
`;

export const TEETH_COLOUR_FRAGMENT = /* glsl */ `${HEAD}${INPUTS}${TOOLS}${TOOTH}${METALS}
uniform vec3 enamelColour;
uniform vec3 gumColour;
uniform float stains;
vec3 gums() {
  vec3 colour = gumColour * (0.86 + 0.3 * clouds(on * 0.35));
  // Blood shows through where the gum is thin.
  float veins = pow(1.0 - abs(2.0 * clouds(on * vec3(0.8, 0.35, 0.8) + 31.0) - 1.0), 9.0);
  colour = mix(colour, colour * vec3(0.95, 0.6, 0.62), 0.22 * veins);
  return mix(colour, colour * vec3(1.08, 1.14, 1.12), 0.3 * smoothstep(0.35, 0.8, spots(on * 1.7).x));
}
vec3 natural() {
  vec3 at = ownPlace();
  float fair = lightOf(enamelColour);
  // Each tooth is a shade of its own, canines the deepest.
  vec3 colour = enamelColour * (1.04 + 0.1 * own.y);
  vec3 deep = colour * vec3(0.86, 0.72, 0.47);
  colour = mix(colour, deep, abs(number - 3.0) < 0.5 ? 0.24 : number > 3.5 ? 0.12 : 0.0);
  // The yellower inside shows through where the enamel is thin by the gum, and nothing is behind it at the edge.
  colour = mix(colour, deep, 0.5 * smoothstep(0.45, -0.05, shows));
  float edge = number < 3.5 ? smoothstep(0.86, 0.99, on.y) : 0.0;
  colour = mix(colour, vec3(0.5, 0.57, 0.64) * fair * 1.1, 0.42 * edge * smoothstep(0.3, 0.75, fair));
  colour *= 0.94 + 0.12 * clouds(at * vec3(0.9, 0.25, 0.9));
  colour = mix(colour, enamelColour * 1.08, 0.12 * smoothstep(0.62, 0.8, clouds(at * 0.8 + 50.0)));
  // Stains gather by the gum, between teeth and in the grooves.
  float held = 0.75 * smoothstep(0.38, -0.02, shows + 0.14 * (clouds(at * 1.1) - 0.5)) + 0.6 * smoothstep(0.55, 1.0, abs(on.x)) + 0.4 * smoothstep(0.48, 0.75, clouds(at * vec3(0.7, 0.4, 0.7) + 80.0)) + 0.06;
  colour = mix(colour, colour * vec3(0.92, 0.74, 0.52), 0.5 * stains);
  colour = mix(colour, vec3(0.15, 0.075, 0.028) * (0.45 + 0.55 * fair), min(0.8, 0.85 * stains * held));
  colour = mix(colour, colour * vec3(0.3, 0.2, 0.12), (0.4 + 0.5 * stains) * grooves());
  colour = mix(colour, enamelColour * vec3(0.74, 0.5, 0.24), 0.8 * wornThrough());
  float rot = decay();
  if (worked(7.0)) {
    // A dying tooth is dull and brown all over, darker towards the holes, and black in them.
    colour = mix(colour, vec3(0.2, 0.125, 0.045) * (0.45 + 0.9 * clouds(at * 0.7)), 0.8 + 0.2 * smoothstep(0.35, 0.6, clouds(at * 0.8 + 3.0)));
    colour = mix(colour, vec3(0.1, 0.045, 0.014), smoothstep(0.0, 0.5, rot) * (0.8 + 0.2 * clouds(at * 3.0)));
    colour = mix(colour, vec3(0.012, 0.007, 0.004), smoothstep(0.55, 0.95, rot));
  }
  float bare = smoothstep(-0.01, 0.01, broken());
  if (bare > 0.0) {
    vec3 inside = enamelColour * vec3(0.84, 0.62, 0.34) * (0.8 + 0.3 * clouds(at * 1.8));
    // From the rim in: enamel, the yellower inside, and what is left of the nerve.
    float line = on.y - broken();
    float inward = 0.55 * clamp((on.y - line) / max(0.05, 1.0 - line), 0.0, 1.0) + 0.45 * (1.0 - max(abs(on.x), abs(on.z)));
    inside = mix(enamelColour * 0.98, inside, smoothstep(0.08, 0.24, inward));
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
  vec3 colour = natural();
  float set = filling();
  if (set > 0.0) {
    vec3 filled = worked(6.0) ? GOLD : AMALGAM * (0.8 + 0.4 * clouds(ownPlace() * 1.4));
    colour = mix(colour, colour * vec3(0.32, 0.26, 0.22), smoothstep(0.0, 0.5, set));
    colour = mix(colour, filled, smoothstep(0.5, 1.0, set));
  }
  // What light there is between teeth has bounced off both.
  float between = 1.0 - 0.35 * beside();
  float neck = mix(0.62, 1.0, smoothstep(-0.08, 0.1, shows));
  colour *= between * neck;
  float metal = capped();
  if (metal > 0.0) {
    vec3 cap = worked(2.0) || (own.z > 0.5 && !worked(1.0) && !worked(3.0) && !worked(4.0)) ? SILVER : worked(3.0) ? ROSE : GOLD;
    cap *= mix(0.55, 1.0, smoothstep(-0.02, 0.06, shows)) * mix(0.7, 1.0, between);
    cap *= 1.0 - 0.5 * grooves();
    if (worked(4.0) && on.z > 0.05) colour *= mix(1.0, 0.45, smoothstep(0.0, 0.5, metal));
    colour = mix(colour, cap, smoothstep(0.4, 0.8, metal));
  }
  result = vec4(toSrgb(colour), 1.0);
}`;

/** As glTF packs it: red is how much light from all round reaches a place, green how rough it is, blue whether it is metal. */
export const TEETH_SURFACE_FRAGMENT = /* glsl */ `${HEAD}${INPUTS}${TOOLS}${TOOTH}${METALS}
void main() {
  readTooth(vPlace, vOpenness);
  if (!isTooth) {
    result = vec4(1.0, 0.34 + 0.12 * clouds(on * 0.9), 0.0, 1.0);
    return;
  }
  vec3 at = ownPlace();
  float rough = 0.24 + 0.12 * clouds(at * 1.2);
  rough = mix(rough, 0.55, smoothstep(-0.01, 0.01, broken()));
  rough = mix(rough, 0.45, wornThrough());
  float rot = decay();
  if (worked(7.0)) rough = mix(0.5, 0.85, rot);
  float set = smoothstep(0.4, 0.8, filling());
  float metal = smoothstep(0.4, 0.8, capped());
  rough = mix(rough, worked(6.0) ? 0.2 : 0.36, set);
  rough = mix(rough, 0.24 + 0.1 * clouds(at * 0.9), metal);
  float open = mix(0.55, 1.0, smoothstep(-0.08, 0.14, shows)) * (1.0 - 0.35 * beside());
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
    result = !swatch ? vec4(1.0, 0.4, 0.0, 1.0) : gem ? vec4(1.0, 0.08, 0.15, 1.0) : which == ${SWATCH.band} ? vec4(1.0, 0.35, 0.0, 1.0) : vec4(1.0, 0.24, METAL_SHARE, 1.0);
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
    colour = which == ${SWATCH.gold} ? GOLD : which == ${SWATCH.rose} ? ROSE : which == ${SWATCH.band} ? bandColour : which == ${SWATCH.steel} ? SILVER * 0.8 : SILVER;
  }
  result = vec4(toSrgb(colour), 1.0);
}`;
