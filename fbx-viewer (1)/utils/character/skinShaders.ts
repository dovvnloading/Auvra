/**
 * The shaders the skin and eye painter (skinPainter.ts) draws with. Skin is painted by where each texel is on the body,
 * not where it is in the picture, so nothing breaks at the picture's seams: places are the unshaped body's own
 * (decimetres, Y up, facing +Z), where the mouth is always at the same height whatever the character's build. Sizes of
 * pores and lines are in millimetres.
 */

const HEAD = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

/** Draws the body laid out flat, as its pictures are, through a window onto part of the picture. */
export const FLAT_BODY_VERTEX = /* glsl */ `${HEAD}
in vec2 uv;
in vec3 place;
in float openness;
/** The part of the picture shown: its corner, then its size. */
uniform vec4 window;
/** -1 where row 0 is the top of what is drawn (a canvas); 1 where it is the first row of a texture read later. */
uniform float rows;
/** Moves the whole drawing, to spread colour a little past the edge of each piece. */
uniform vec2 nudge;
out vec2 vUv;
out vec3 vPlace;
out float vOpenness;
void main() {
  vec2 at = (uv - window.xy) / window.zw;
  gl_Position = vec4(at.x * 2.0 - 1.0 + nudge.x, rows * (at.y * 2.0 - 1.0) + nudge.y, 0.0, 1.0);
  vUv = uv;
  vPlace = place;
  vOpenness = openness;
}`;

/** Fills everything: one triangle larger than the view. */
export const FILL_VERTEX = /* glsl */ `${HEAD}
uniform vec4 window;
uniform float rows;
out vec2 vUv;
void main() {
  vec2 corner = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(corner, 0.0, 1.0);
  vUv = window.xy + window.zw * vec2(corner.x * 0.5 + 0.5, rows * corner.y * 0.5 + 0.5);
}`;

export const COPY_FRAGMENT = /* glsl */ `${HEAD}
in vec2 vUv;
uniform sampler2D picture;
uniform float share;
out vec4 result;
void main() { result = vec4(texture(picture, vUv).rgb, share); }`;

const TOOLS = /* glsl */ `
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float lightOf(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

uvec3 scramble(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 chance(vec3 cell) { return vec3(scramble(uvec3(ivec3(cell) + 32768))) / 4294967295.0; }

/** Smooth noise, 0 to 1. */
float noise(vec3 p) {
  vec3 cell = floor(p);
  vec3 t = p - cell;
  t = t * t * (3.0 - 2.0 * t);
  float low = mix(mix(chance(cell).x, chance(cell + vec3(1, 0, 0)).x, t.x), mix(chance(cell + vec3(0, 1, 0)).x, chance(cell + vec3(1, 1, 0)).x, t.x), t.y);
  float high = mix(mix(chance(cell + vec3(0, 0, 1)).x, chance(cell + vec3(1, 0, 1)).x, t.x), mix(chance(cell + vec3(0, 1, 1)).x, chance(cell + vec3(1)).x, t.x), t.y);
  return mix(low, high, t.z);
}
float clouds(vec3 p) { return (noise(p) + 0.5 * noise(p * 2.03 + 7.1) + 0.25 * noise(p * 4.1 + 3.7)) / 1.75; }

/** Scattered points: how far the nearest is and the next nearest, and a number of its own for the nearest. */
vec3 spots(vec3 p) {
  vec3 cell = floor(p);
  vec3 found = vec3(9.0, 9.0, 0.0);
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 there = cell + vec3(x, y, z);
    vec3 own = chance(there);
    float away = length(there + 0.15 + 0.7 * own - p);
    if (away < found.x) found = vec3(away, found.x, fract(own.x * 17.0 + own.y * 5.0));
    else if (away < found.y) found.y = away;
  }
  return found;
}

/** 1 at the middle of an oval on the body, 0 at its edge and beyond. */
float oval(vec3 at, vec3 middle, vec3 reach) { return smoothstep(1.0, 0.0, length((at - middle) / reach)); }

/** The body's places with its two sides as one. */
vec3 oneSide(vec3 place) { return vec3(abs(place.x), place.yz); }

/** How far inside the edge of the lips a place is, in decimetres (negative outside them). */
float lipDepth(vec3 place) {
  float across = abs(place.x) / 0.268;
  float bow = max(0.0, 1.0 - across * across);
  float top = 6.612 + 0.1 * pow(bow, 0.8) - 0.013 * exp(-pow(place.x / 0.03, 2.0));
  float bottom = 6.612 - 0.124 * pow(bow, 0.62);
  float inside = min(top - place.y, place.y - bottom);
  return place.z > 1.2 && across < 1.0 ? inside : -abs(inside) - 0.02;
}
float lipShare(vec3 place) { return smoothstep(-0.004, 0.014, lipDepth(place)); }

/** 1 where hair grows on the scalp, falling away over a couple of centimetres at the hairline. */
float scalpShare(vec3 place) {
  float z = place.z;
  float line = 6.66;
  line = mix(line, 6.78, smoothstep(0.0, 0.2, z));
  line = mix(line, 7.32, smoothstep(0.2, 0.5, z));
  line = mix(line, 7.42, smoothstep(0.62, 0.86, z));
  line = mix(line, 7.78, smoothstep(0.86, 1.06, z));
  line = mix(line, 8.0, smoothstep(1.06, 1.34, z));
  float rough = (noise(place * 9.0) - 0.5) * 0.09;
  float ear = smoothstep(0.7, 0.76, abs(place.x)) * step(6.75, place.y) * step(place.y, 7.4) * step(0.3, z) * step(z, 0.75);
  return smoothstep(-0.09, 0.1, place.y - line + rough) * (1.0 - ear);
}

/** Where skin is oiliest: down the nose, over the forehead and on the chin. */
float oilShare(vec3 place) {
  vec3 at = oneSide(place);
  return clamp(oval(place, vec3(0.0, 6.98, 1.6), vec3(0.24, 0.4, 0.5)) * 1.1
    + 0.8 * oval(place, vec3(0.0, 7.72, 1.45), vec3(0.55, 0.42, 0.6))
    + 0.5 * oval(place, vec3(0.0, 6.35, 1.45), vec3(0.26, 0.24, 0.4))
    + 0.35 * oval(at, vec3(0.36, 7.08, 1.35), vec3(0.18, 0.12, 0.4)), 0.0, 1.0);
}

/** Where blood shows most: cheeks, the nose's tip and wings, ears and chin. */
float flushShare(vec3 place) {
  vec3 at = oneSide(place);
  return clamp(0.9 * oval(at, vec3(0.42, 6.98, 1.2), vec3(0.3, 0.26, 0.6))
    + 0.9 * oval(place, vec3(0.0, 6.92, 1.62), vec3(0.24, 0.16, 0.36))
    + 0.8 * oval(at, vec3(0.8, 7.08, 0.5), vec3(0.16, 0.42, 0.34))
    + 0.35 * oval(place, vec3(0.0, 6.32, 1.45), vec3(0.24, 0.16, 0.36)), 0.0, 1.0);
}

float eyelidShare(vec3 place) { return oval(oneSide(place), vec3(0.33, 7.3, 1.3), vec3(0.21, 0.13, 0.4)); }
`;

/**
 * What the skin is like up close: red is how far it stands out (millimetres), green how rough it is, blue how deep in a
 * pore it is. Later steps read this.
 */
export const RELIEF_FRAGMENT = /* glsl */ `${HEAD}
in vec2 vUv;
in vec3 vPlace;
in float vOpenness;
uniform sampler2D skin;
uniform vec4 window;
/** 0 for the young, 1 for the old. */
uniform float old;
out vec4 result;
${TOOLS}
/** How much of a pattern repeating \`perMillimetre\` times this picture can show: none of what would only flicker. */
float shown(float perMillimetre, float texel) { return 1.0 - smoothstep(0.22, 0.5, perMillimetre * texel); }
void main() {
  vec3 mm = vPlace * 100.0;
  float texel = max(length(dFdx(mm)), length(dFdy(mm)));
  // Toward the edge of an enlarged part, detail fades to what the picture it meets there can show.
  vec2 inward = min((vUv - window.xy) / window.zw, 1.0 - (vUv - window.xy) / window.zw);
  if (window.z < 1.0) texel = mix(texel / window.z, texel, smoothstep(0.0, 0.1, min(inward.x, inward.y)));
  float lips = lipShare(vPlace);
  float oil = oilShare(vPlace);
  float scalp = scalpShare(vPlace);
  float lid = eyelidShare(vPlace);
  float face = smoothstep(6.0, 6.25, vPlace.y);
  vec3 cheek = oneSide(vPlace);
  float porous = face * clamp(0.35 + 0.65 * oval(cheek, vec3(0.3, 6.98, 1.35), vec3(0.34, 0.34, 0.6)) + 0.6 * oil, 0.0, 1.0) * (1.0 - lid) * (1.0 - lips);

  float height = 0.0;
  // Pores: small pits, no two the same size.
  vec3 pores = spots(mm * 0.82);
  float pit = smoothstep(0.42, 0.06, pores.x) * (0.35 + 0.65 * pores.z) * porous * shown(0.82, texel);
  height -= 0.075 * pit;
  // The fine net of lines between them, coarser on the body than on the face.
  float net = mix(0.75, 1.7, face);
  vec3 lines = spots(mm * net + 11.0);
  height += 0.03 * smoothstep(0.0, 0.22, lines.y - lines.x) * mix(1.5, 1.0, face) * (1.0 - lips) * shown(net, texel);
  // Slow rises and falls, so no part is perfectly smooth.
  height += 0.10 * (clouds(mm * 0.22) - 0.5) + 0.05 * (noise(mm * 0.7) - 0.5) * shown(0.7, texel);
  // Lips crease up and down.
  float crease = abs(noise(vec3(mm.x * 1.15, mm.y * 0.16, mm.z * 0.16)) * 2.0 - 1.0);
  crease = mix(crease, abs(noise(vec3(mm.x * 2.4, mm.y * 0.3, 5.0)) * 2.0 - 1.0), 0.35);
  height -= 0.15 * (1.0 - smoothstep(0.0, 0.4, crease)) * lips;
  // Lines, folds, nails and knuckles as the skin's own picture shows them: darker than round about means deeper.
  float here = lightOf(texture(skin, vUv).rgb);
  float around = lightOf(textureLod(skin, vUv, 3.5).rgb);
  height += (here - around) * mix(2.2, 5.5, old) * (1.0 - scalp) * (1.0 - lips * 0.8);
  // Short hair roots.
  height += 0.05 * (noise(mm * vec3(1.6)) - 0.5) * scalp * shown(1.6, texel);

  float rough = mix(0.56, 0.52, face);
  rough = mix(rough, 0.38, oil);
  rough = mix(rough, 0.46, lid);
  rough = mix(rough, 0.34 + 0.12 * (1.0 - smoothstep(0.0, 0.4, crease)), lips);
  rough = mix(rough, 0.7, scalp);
  rough += 0.09 * (clouds(mm * 0.35 + 21.0) - 0.5) + 0.14 * pit + 0.05 * old;
  result = vec4(height, clamp(rough, 0.2, 0.95), pit, 1.0);
}`;

/** The skin's normal picture, from its relief: right and up are positive, as glTF has them. */
export const NORMAL_FRAGMENT = /* glsl */ `${HEAD}
in vec2 vUv;
in vec3 vPlace;
in float vOpenness;
uniform sampler2D relief;
uniform vec4 window;
out vec4 result;
float heightAt(ivec2 at) { return texelFetch(relief, clamp(at, ivec2(0), textureSize(relief, 0) - 1), 0).r; }
void main() {
  vec3 mm = vPlace * 100.0;
  float across = max(length(dFdx(mm)), 0.02);
  float upward = max(length(dFdy(mm)), 0.02);
  ivec2 at = ivec2((vUv - window.xy) / window.zw * vec2(textureSize(relief, 0)));
  float slopeX = (heightAt(at + ivec2(1, 0)) - heightAt(at - ivec2(1, 0))) / (2.0 * across);
  float slopeY = (heightAt(at - ivec2(0, 1)) - heightAt(at + ivec2(0, 1))) / (2.0 * upward);
  vec2 slope = vec2(slopeX, slopeY);
  // Steeper than this is a fault in the picture, not skin.
  slope *= 0.9 / max(0.9, length(slope));
  result = vec4(normalize(vec3(-slope, 1.0)) * 0.5 + 0.5, 1.0);
}`;

/** The skin's surface picture, as glTF packs it: red is how much light from all round reaches it, green its roughness. */
export const SURFACE_FRAGMENT = /* glsl */ `${HEAD}
in vec2 vUv;
in vec3 vPlace;
in float vOpenness;
uniform sampler2D relief;
uniform vec4 window;
out vec4 result;
${TOOLS}
void main() {
  vec4 here = texture(relief, (vUv - window.xy) / window.zw);
  float open = pow(clamp(vOpenness * 1.08, 0.0, 1.0), 1.7);
  // Light goes through lips, so they are never as dark where they meet as their shape alone would have them.
  open = mix(open, 0.35 + 0.65 * open, lipShare(vPlace));
  result = vec4(open * (1.0 - 0.35 * here.b), here.g, 0.0, 1.0);
}`;

/** The skin's colour. */
export const COLOUR_FRAGMENT = /* glsl */ `${HEAD}
in vec2 vUv;
in vec3 vPlace;
in float vOpenness;
uniform sampler2D skin;
uniform sampler2D relief;
uniform vec4 window;
/** Hair colour, in linear light, and how thickly its roots show on the scalp. */
uniform vec3 hairColour;
uniform float roots;
/** 0 the lightest skin, 1 the darkest. */
uniform float tone;
uniform float flush;
out vec4 result;
${TOOLS}
/** A patch of forehead, in the picture: plain skin, to stand in for the painted scalp. */
const vec2 FOREHEAD = vec2(0.795, 0.5176);
void main() {
  vec3 mm = vPlace * 100.0;
  vec3 colour = toLinear(texture(skin, vUv).rgb);
  float pit = texture(relief, (vUv - window.xy) / window.zw).b;
  float lips = lipShare(vPlace);

  // The scalp: the stored pictures have stubble of one colour painted on. Its light and dark is kept, in the hair's colour.
  float scalp = scalpShare(vPlace);
  vec3 plain = toLinear(textureLod(skin, FOREHEAD, 5.0).rgb);
  float stubble = clamp(1.0 - lightOf(colour) / max(lightOf(plain), 1e-3), 0.0, 1.0);
  float grown = clamp((0.45 + 1.1 * stubble) * roots, 0.0, 1.0);
  colour = mix(colour, mix(plain, hairColour, grown), scalp);

  // Skin is never one colour: patches a little darker or redder, down to freckle size.
  float patchy = clouds(mm * 0.11);
  float speckled = clouds(mm * 0.75 + 31.0);
  float skinOnly = (1.0 - scalp) * (1.0 - 0.6 * lips);
  colour *= 1.0 + skinOnly * (0.10 * (patchy - 0.5) + 0.14 * (speckled - 0.5));
  float blood = clouds(mm * 0.3 + 57.0);
  float red = skinOnly * (flush * flushShare(vPlace) * (0.55 + 0.9 * blood) + 0.22 * (blood - 0.45)) * (1.0 - 0.55 * tone);
  colour *= mix(vec3(1.0), vec3(1.05, 0.80, 0.78), clamp(red, -0.5, 1.0));
  colour *= 1.0 - 0.16 * pit;

  result = vec4(toSrgb(colour), 1.0);
}`;

const STRAND_WAY = /* glsl */ `
in vec2 vUv;
/** Which way is across the strands (the kit's picture). */
uniform sampler2D across;
uniform float size;
out vec4 result;
vec2 alongAt(vec2 at, vec2 before) {
  // The picture gives right and up; the strand runs square to it, and in a picture's own texels down is positive.
  vec2 way = texture(across, at / size).rg * 2.0 - 1.0;
  vec2 along = normalize(vec2(way.y, way.x) + 1e-5);
  return dot(along, before) < 0.0 ? -along : along;
}
`;

/**
 * Strands finer than a hair style's stored pictures hold, grown along the way its hair runs: noise smeared along the
 * strands, here a little way and in STRANDS_FRAGMENT a long way. Red is the finest strands, green coarser ones, blue
 * whole locks.
 */
export const STRANDS_START_FRAGMENT = /* glsl */ `${HEAD}${STRAND_WAY}${TOOLS}
float grain(vec2 p, float layer) {
  vec2 cell = floor(p);
  vec2 t = p - cell;
  t = t * t * (3.0 - 2.0 * t);
  return mix(mix(chance(vec3(cell, layer)).x, chance(vec3(cell + vec2(1, 0), layer)).x, t.x), mix(chance(vec3(cell + vec2(0, 1), layer)).x, chance(vec3(cell + vec2(1, 1), layer)).x, t.x), t.y);
}
void main() {
  vec2 start = vUv * size;
  vec2 first = alongAt(start, vec2(0.0, 1.0));
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int side = 0; side < 2; side++) {
    vec2 at = start;
    vec2 way = side == 0 ? first : -first;
    for (int step = 0; step < 9; step++) {
      float weight = (side == 1 && step == 0) ? 0.0 : 1.0 - float(step) / 9.0;
      sum += weight * vec3(grain(at * 0.9, 1.0), grain(at * 0.42, 2.0), grain(at * 0.085, 3.0));
      total += weight;
      way = alongAt(at, way);
      at += way;
    }
  }
  result = vec4(sum / total, 1.0);
}`;

export const STRANDS_FRAGMENT = /* glsl */ `${HEAD}${STRAND_WAY}
uniform sampler2D started;
void main() {
  vec2 start = vUv * size;
  vec2 first = alongAt(start, vec2(0.0, 1.0));
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int side = 0; side < 2; side++) {
    vec2 at = start;
    vec2 way = side == 0 ? first : -first;
    for (int step = 0; step < 28; step++) {
      float weight = (side == 1 && step == 0) ? 0.0 : 1.0 - float(step) / 28.0;
      sum += weight * texture(started, at / size).rgb;
      total += weight;
      // Two short moves keep to a bend that one long one would cut across.
      for (int half_ = 0; half_ < 2; half_++) {
        way = alongAt(at, way);
        at += way * 3.0;
      }
    }
  }
  // Averaging pulls everything to the middle: spread it out again.
  result = vec4(clamp((sum / total - 0.5) * vec3(18.0, 11.0, 5.0) + 0.5, 0.0, 1.0), 1.0);
}`;

const HAIR_INPUTS = /* glsl */ `
in vec2 vUv;
uniform sampler2D shade;
uniform sampler2D strands;
uniform sampler2D cover;
out vec4 result;
`;

/** Hair's colour. */
export const HAIR_COLOUR_FRAGMENT = /* glsl */ `${HEAD}${HAIR_INPUTS}${TOOLS}
uniform vec3 colour;
/** What the stored light and shade averages. */
uniform float mean;
void main() {
  vec3 fine = texture(strands, vUv).rgb;
  float light = pow(toLinear(texture(shade, vUv).rgb).r / mean, 1.2);
  vec3 painted = colour * light * mix(0.5, 1.5, fine.r) * mix(0.84, 1.16, fine.g);
  // No head of hair is one colour: some locks are lighter and warmer.
  painted *= mix(vec3(0.93, 0.92, 0.93), vec3(1.1, 1.05, 1.0), fine.b);
  result = vec4(toSrgb(painted), 1.0);
}`;

/** Hair's normal picture: each strand stands out, and so does each lock. Right and up are positive. */
export const HAIR_NORMAL_FRAGMENT = /* glsl */ `${HEAD}${HAIR_INPUTS}
float standsOut(vec2 at) {
  vec2 fine = texture(strands, at).rg;
  return 0.75 * fine.r + 0.4 * fine.g + 0.8 * textureLod(shade, at, 1.0).r;
}
void main() {
  vec2 texel = 1.0 / vec2(textureSize(strands, 0));
  float right = standsOut(vUv + vec2(texel.x, 0.0)) - standsOut(vUv - vec2(texel.x, 0.0));
  float upward = standsOut(vUv - vec2(0.0, texel.y)) - standsOut(vUv + vec2(0.0, texel.y));
  vec2 slope = vec2(right, upward) * 1.1;
  slope *= 1.2 / max(1.2, length(slope));
  result = vec4(normalize(vec3(-slope, 1.0)) * 0.5 + 0.5, 1.0);
}`;

/** How much of each texel hair covers: toward its edges, single strands end one after another. */
export const HAIR_COVER_FRAGMENT = /* glsl */ `${HEAD}${HAIR_INPUTS}
void main() {
  float here = texture(cover, vUv).r;
  float around = textureLod(cover, vUv, 3.2).r;
  vec3 fine = texture(strands, vUv).rgb;
  float edge = 1.0 - smoothstep(0.6, 0.98, around);
  float kept = smoothstep(0.32, 0.6, here + edge * (0.35 * (fine.r - 0.5) + 0.45 * (fine.g - 0.5)));
  // Hair too thin to be a sheet is left to the locks growing there.
  kept *= smoothstep(0.3, 0.6, textureLod(cover, vUv, 5.0).r);
  result = vec4(vec3(mix(here, kept * smoothstep(0.02, 0.2, here), step(0.02, edge))), 1.0);
}`;

/**
 * The tufts locks of hair wear (hairLocks.ts), side by side, roots at the top: thick ones, then two thin ones, then a few
 * stray hairs. Every strand is drawn on its own: it starts and ends where it likes, and leans in toward the others. The
 * upper half of the picture has them straight, the lower half in coils.
 */
export const TUFTS_FRAGMENT = /* glsl */ `${HEAD}
in vec2 vUv;
uniform vec3 colour;
uniform float tufts;
/** 0 its colour, 1 which way it faces, 2 how much is there. */
uniform float kind;
out vec4 result;
${TOOLS}
vec4 ofStrand(float tuft, float strand) { return vec4(chance(vec3(tuft, strand, 7.0)), chance(vec3(strand, tuft, 13.0)).x); }
void main() {
  float at = vUv.x * tufts;
  float tuft = floor(at);
  float x = fract(at);
  float y = fract(vUv.y * 2.0);
  bool coiled = vUv.y > 0.5;
  bool thin = tuft > 4.5;
  bool stray = tuft > 6.5;
  int strands = stray ? 5 : thin ? 15 : coiled ? 30 : 44;
  float cover = 0.0;
  float light = 1.0;
  float lean = 0.0;
  for (int strand = 0; strand < strands; strand += 1) {
    vec4 one = ofStrand(tuft, float(strand));
    vec4 two = ofStrand(tuft + 64.0, float(strand));
    // A lock is thickest in the middle, and its strands draw together toward its end.
    float from = 0.5 + (one.x - 0.5) * (0.72 + 0.2 * one.y);
    float gather = stray ? -0.15 : (0.35 + 0.4 * two.x) * smoothstep(0.25, 1.0, y);
    float middle = mix(from, 0.5 + 0.12 * (two.y - 0.5), gather);
    middle += (stray ? 0.05 : 0.018) * sin(y * (3.0 + 6.0 * two.z) + 6.283 * two.w) * smoothstep(0.0, 0.3, y);
    float turned = 0.0;
    float slant = 1.0;
    if (coiled) {
      float turns = 6.283 * (3.5 + 3.5 * two.z);
      float reach = (0.06 + 0.1 * two.x) * smoothstep(0.0, 0.12, y);
      turned = cos(y * turns + 6.283 * one.y);
      middle = mix(from, middle, 0.4) + reach * sin(y * turns + 6.283 * one.y);
      // A strand crossing the picture slantwise is as thick as one running down it.
      slant = sqrt(1.0 + pow(reach * turns * turned * 0.5, 2.0));
    }
    float starts = 0.2 * one.z * one.z;
    float ends = 1.0 - (stray ? 0.25 : 0.55) * one.w * one.w * one.w - 0.02;
    float width = (stray ? 0.011 : mix(0.011, 0.022, two.w)) * (1.0 - 0.65 * smoothstep(ends - 0.4, ends, y));
    float away = (x - middle) / (width * slant);
    float there = (1.0 - smoothstep(0.65, 1.0, abs(away))) * smoothstep(starts, starts + 0.08, y) * (1.0 - smoothstep(ends - 0.06, ends, y));
    if (there <= 0.0) continue;
    light = mix(light, (0.5 + 1.0 * two.y * two.y) * (1.0 + 0.35 * turned), there);
    lean = mix(lean, clamp(away, -1.0, 1.0), there);
    cover = max(cover, there);
  }
  // No strand reaches the edges of its own tuft, or it would show in the next.
  cover *= smoothstep(0.0, 0.03, x) * smoothstep(0.0, 0.03, 1.0 - x);
  if (kind < 0.5) result = vec4(toSrgb(colour * light * mix(0.8, 1.0, smoothstep(0.0, 0.3, y)) * mix(1.0, 1.12, smoothstep(0.6, 1.0, y))), 1.0);
  else if (kind < 1.5) result = vec4(normalize(vec3(lean * 0.75, 0.0, 1.0)) * 0.5 + 0.5, 1.0);
  else result = vec4(vec3(cover), 1.0);
}`;

/** The same change of colour where no body is drawn, so nothing else bleeds in at the edges. */
export const SPARE_FRAGMENT = /* glsl */ `${HEAD}
in vec2 vUv;
uniform sampler2D skin;
uniform vec4 plain;
uniform float usesSkin;
out vec4 result;
void main() { result = usesSkin > 0.5 ? vec4(texture(skin, vUv).rgb, 1.0) : plain; }`;

/**
 * Both eyes, seen from the front, as the eye mesh wears them. Each eye is a disc about its iris; one iris radius is 1.
 */
export const EYES_FRAGMENT = /* glsl */ `${HEAD}
in vec2 vUv;
uniform vec4 middles;
uniform float irisSize;
uniform vec3 innerColour;
uniform vec3 outerColour;
uniform float pupil;
uniform vec3 white;
uniform float veins;
out vec4 result;
${TOOLS}
void main() {
  bool left = distance(vUv, middles.xy) < distance(vUv, middles.zw);
  vec2 at = (vUv - (left ? middles.xy : middles.zw)) / irisSize;
  float seed = left ? 0.0 : 40.0;
  float away = length(at);
  float turn = atan(at.y, at.x);
  // Going round as a point on a circle, so the pattern meets itself.
  vec2 around = vec2(cos(turn), sin(turn));

  // The white: warmer and veined toward the corners.
  float outward = smoothstep(1.0, 2.3, away);
  vec3 eyeWhite = white * mix(vec3(1.0), vec3(0.93, 0.70, 0.63), outward * 0.8);
  vec3 bend = vec3(at * 1.4, seed) + 0.5 * vec3(noise(vec3(at * 3.0, seed)), noise(vec3(at * 3.0, seed + 9.0)), 0.0);
  float vein = 1.0 - smoothstep(0.0, 0.07, abs(noise(bend * vec3(1.3, 3.4, 1.0)) - 0.5));
  vein = max(vein, 0.7 * (1.0 - smoothstep(0.0, 0.05, abs(noise(bend * vec3(2.6, 5.2, 1.0) + 13.0) - 0.5))));
  eyeWhite = mix(eyeWhite, vec3(0.55, 0.09, 0.07), vein * veins * smoothstep(1.1, 2.1, away) * 0.7);
  eyeWhite *= 1.0 + 0.05 * (clouds(vec3(at * 2.0, seed)) - 0.5);

  // The iris: threads running out from the pupil, a paler ruffle round it and a dark rim.
  float threads = noise(vec3(around * 26.0, away * 1.6 + seed)) * 0.55 + noise(vec3(around * 52.0, away * 2.4 + seed)) * 0.45;
  float waves = noise(vec3(around * 7.0, away * 3.0 + seed));
  float ruffle = pupil + 0.17 + 0.07 * waves;
  vec3 iris = mix(innerColour, outerColour, smoothstep(ruffle - 0.08, ruffle + 0.22, away));
  iris *= 0.45 + 1.15 * pow(threads, 1.25);
  iris *= 1.0 + 0.6 * exp(-pow((away - ruffle) / 0.05, 2.0)) * (0.4 + threads);
  // Holes in the weave show the dark behind it.
  vec3 holes = spots(vec3(around * 5.0, away * 5.0 + seed));
  iris *= 1.0 - 0.45 * smoothstep(0.3, 0.12, holes.x) * smoothstep(ruffle, ruffle + 0.1, away);
  // Light comes in from above and gathers on the far, lower side.
  iris *= 0.72 + 0.62 * smoothstep(-0.7, 0.8, at.y);
  iris *= mix(1.0, 0.2, smoothstep(0.76, 0.99, away));
  iris *= smoothstep(pupil - 0.025, pupil + 0.035, away + 0.02 * (threads - 0.5));

  float isWhite = smoothstep(0.93, 1.1, away);
  vec3 colour = mix(iris, eyeWhite, isWhite);
  // A soft dark line where the white begins.
  colour *= 1.0 - 0.28 * exp(-pow((away - 1.05) / 0.09, 2.0));
  // The upper lid shades the top of the eye, and both corners lie deep.
  colour *= mix(0.3, 1.0, smoothstep(-0.95, 0.15, at.y + 0.08 * abs(at.x)));
  colour *= mix(1.0, 0.72, smoothstep(0.55, 1.0, at.y));
  colour *= mix(1.0, 0.5, smoothstep(1.35, 2.3, away));
  result = vec4(toSrgb(colour), 1.0);
}`;
