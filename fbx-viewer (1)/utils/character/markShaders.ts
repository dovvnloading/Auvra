import { ROUND_STEPS } from './skinReach';

/**
 * The shaders marks on the skin are drawn with (markPainter.ts), and what the skin's own shaders (skinShaders.ts) make of
 * them. As all of the skin, marks are drawn by where each texel is on the unshaped body, so none breaks at a seam.
 *
 * Colours are kept as their square roots, in which few steps go a long way in the dark, and multiplied by their cover.
 */

const HEAD = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

export const MARK_VERTEX = /* glsl */ `${HEAD}
in vec2 uv;
in vec3 place;
in vec3 facing;
uniform vec4 window;
uniform float rows;
uniform vec2 nudge;
out vec3 vPlace;
out vec3 vFacing;
void main() {
  vec2 at = (uv - window.xy) / window.zw;
  gl_Position = vec4(at.x * 2.0 - 1.0 + nudge.x, rows * (at.y * 2.0 - 1.0) + nudge.y, 0.0, 1.0);
  vPlace = place;
  vFacing = facing;
}`;

/** How many places of a stroke are looked at together: the rest are passed over where they are too far off. */
export const TRACK_STEP = 12;
/** The track's picture is this many texels across, a place in each. */
export const TRACK_ACROSS = 512;

const FIRST = /* glsl */ `
in vec3 vPlace;
in vec3 vFacing;
/** -1 to draw a mark on the other side of the body. */
uniform float side;
uniform float flow;
out vec4 result;
/** The size of a texel here, in decimetres. */
float texelHere() { return max(length(dFdx(vPlace)), length(dFdy(vPlace))); }
`;

/** A brush stroke. Red to blue are its colour and alpha its cover. */
export const STROKE_FRAGMENT = (tools: string): string => /* glsl */ `${HEAD}${FIRST}
/** Its places, and how wide it is at each; below them the middle of every few of them together, and how far they reach from it. */
uniform sampler2D track;
uniform float count;
/** From its middle to its edge, in decimetres. */
uniform float size;
uniform float soft;
uniform vec3 colour;
/** 0 for what goes on evenly, 1 for skin of another colour, 2 for blood, 3 for dirt, 4 for paint. */
uniform float grain;
${tools}
void main() {
  vec3 at = vec3(vPlace.x * side, vPlace.yz);
  vec3 mm = vPlace * 100.0;
  float texel = texelHere();
  if (grain > 0.5 && grain < 2.5) {
    // Its edge wanders.
    float reach = grain < 1.5 ? 0.6 : 0.42;
    vec3 way = vec3(clouds(at * (0.55 / size) + 3.0), clouds(at * (0.55 / size) + 41.0), clouds(at * (0.55 / size) + 77.0)) - 0.5;
    at += way * size * reach;
    // Skin of another colour has a coast, not an outline: bays and points within its bends.
    if (grain < 1.5) at += (vec3(clouds(at * (1.7 / size) + 13.0), clouds(at * (1.7 / size) + 51.0), clouds(at * (1.7 / size) + 87.0)) - 0.5) * size * 0.55;
  }
  // Finer than a texel it only gets fainter.
  float wide = max(size, texel * 0.75);
  float least = 9.0;
  int last = int(count + 0.5) - 1;
  for (int first = 0; first <= last; first += ${TRACK_STEP}) {
    vec4 round = texelFetch(track, ivec2(first / ${TRACK_STEP}, 1), 0);
    if (length(at - round.xyz) > round.w + wide * 1.05) continue;
    vec4 from = texelFetch(track, ivec2(first, 0), 0);
    if (last == 0) least = length(at - from.xyz) / (wide * from.w);
    for (int step = 1; step <= ${TRACK_STEP}; step++) {
      if (first + step > last) break;
      vec4 to = texelFetch(track, ivec2(first + step, 0), 0);
      vec3 way = to.xyz - from.xyz;
      float along = clamp(dot(at - from.xyz, way) / max(dot(way, way), 1e-9), 0.0, 1.0);
      least = min(least, length(at - from.xyz - way * along) / (wide * mix(from.w, to.w, along)));
      from = to;
    }
  }
  if (least > 1.6) discard;
  float edge = max(soft, min(1.0, 1.1 * texel / wide));
  float cover = 1.0 - smoothstep(1.0 - edge, 1.0 + 0.5 * min(1.0, texel / wide), least);
  cover *= min(1.0, size / wide);
  vec3 shade = colour;
  if (grain > 3.5) cover *= 0.94 + 0.06 * noise(mm * 1.4);
  else if (grain > 2.5) {
    // Dirt is smeared thick here and thin there, and caught in the skin's grain where it is thin.
    float smeared = 0.55 * clouds(mm * 0.055 + 9.0) + 0.45 * clouds(mm * 0.21 + 50.0);
    float grained = noise(mm * 1.3) * 0.6 + noise(mm * 2.7 + 8.0) * 0.4;
    float thick = cover * (0.45 + 0.8 * smoothstep(0.22, 0.78, smeared));
    cover = clamp(thick - 0.4 * grained * (1.0 - 0.7 * thick), 0.0, 0.88);
    shade *= 0.8 + 0.6 * smeared;
  } else if (grain > 1.5) shade *= mix(1.3, 0.78, smoothstep(0.2, 1.0, cover)) * (0.82 + 0.36 * clouds(mm * 0.2));
  else if (grain > 0.5) cover *= 0.72 + 0.4 * clouds(mm * 0.35 + 23.0);
  cover = clamp(cover, 0.0, 1.0) * flow;
  result = vec4(shade * cover, cover);
}`;

const LAID = /* glsl */ `
/** The design, its colours multiplied by its cover. */
uniform sampler2D design;
/** How many texels across it is, and 1 for each way it is to be turned about. */
uniform float across;
uniform vec2 turned;
uniform vec3 tint;
/** 1 for colours of its own, 0 for \`tint\`. */
uniform float ownColours;
vec4 laid(vec2 at, float perTexel) {
  vec4 seen = textureLod(design, mix(at, 1.0 - at, turned), max(0.0, log2(max(perTexel * across, 1e-6))));
  return vec4(ownColours > 0.5 ? seen.rgb : tint * seen.a, seen.a) * flow;
}
`;

/** A design laid on the skin round a place, going over it as a sheet would. */
export const DESIGN_FRAGMENT = /* glsl */ `${HEAD}${FIRST}
uniform vec3 middle;
uniform vec3 right;
uniform vec3 up;
uniform vec3 ahead;
/** Half as wide and as high as it is, in decimetres. */
uniform vec2 extent;
${LAID}
void main() {
  vec3 facing = normalize(vec3(vFacing.x * side, vFacing.yz));
  vec3 off = vec3(vPlace.x * side, vPlace.yz) - middle;
  // Where the skin has turned away from it the sheet has gone round with it, farther than it looks from the front.
  float toward = clamp(dot(facing, ahead), -1.0, 1.0);
  vec3 bend = facing - toward * ahead;
  float away = length(bend);
  if (away > 1e-3) {
    bend /= away;
    float angle = atan(away, toward);
    float gone = dot(off, bend);
    // How round the skin is there: from how far aside it is in front, and from how far behind on the far side.
    float round_ = mix(gone / away, -dot(off, ahead) / (1.0 - toward), smoothstep(1.2, 2.2, angle));
    off += bend * (round_ * angle - gone);
  }
  vec2 at = vec2(dot(off, right), dot(off, up)) / extent;
  if (max(abs(at.x), abs(at.y)) > 1.0) discard;
  result = laid(vec2(0.5 + 0.5 * at.x, 0.5 - 0.5 * at.y), texelHere() / (2.0 * extent.x));
}`;

/** A design that goes round a limb, over and over. */
export const BAND_FRAGMENT = /* glsl */ `${HEAD}${FIRST}
uniform vec3 middle;
uniform vec3 axis;
uniform vec3 ahead;
uniform vec3 aside;
uniform float high;
/** How often it is repeated, and how long it is each time. */
uniform float repeats;
uniform float each;
/** The share of the way round at each of a number of even turns. */
uniform vec4 turns[${Math.ceil((ROUND_STEPS + 1) / 4)}];
${LAID}
float goneAt(int step) { return turns[step / 4][step % 4]; }
void main() {
  vec3 off = vec3(vPlace.x * side, vPlace.yz) - middle;
  float down = 0.5 - dot(off, axis) / high;
  if (down < 0.0 || down > 1.0) discard;
  float turn = atan(dot(off, aside), dot(off, ahead)) / 6.283185307;
  turn = (turn < 0.0 ? turn + 1.0 : turn) * ${ROUND_STEPS.toFixed(1)};
  int step = min(int(turn), ${ROUND_STEPS - 1});
  float gone = mix(goneAt(step), goneAt(step + 1), turn - float(step));
  result = laid(vec2(fract(gone * repeats + 0.5), down), texelHere() / each);
}`;

/** Lays a whole layer over what its kind shares a picture with. */
export const LAYER_FRAGMENT = /* glsl */ `${HEAD}
uniform sampler2D layer;
uniform float strength;
/** For a layer with no colour of its own, which of a texel's four numbers it is kept in; none for one with. */
uniform vec4 kept;
out vec4 result;
void main() {
  vec4 seen = texelFetch(layer, ivec2(gl_FragCoord.xy), 0) * strength;
  result = dot(kept, vec4(1.0)) > 0.0 ? kept * seen.a : seen;
}`;

/** The marks at a texel, for the skin's own shaders. They need \`noise\`, \`clouds\` and \`spots\`. */
export const MARKED = /* glsl */ `
/** Ink in the skin, and what lies on it, as colours multiplied by their cover. */
uniform sampler2D markInk;
uniform sampler2D markCoat;
/** How far it is a raised scar, a sunken one, burnt, and wet. */
uniform sampler2D markFlesh;
/** How far it has lost its colour, is bruised, and has a vein under it. */
uniform sampler2D markTone;
/** 1 where there are any marks. */
uniform float marked;
/** Where those pictures begin in what is drawn, and how large all of that is, in texels. */
uniform vec2 markFrom;
uniform float drawnSize;
uniform vec2 nudge;

ivec2 markPlace() { return ivec2(floor(gl_FragCoord.xy - nudge * 0.5 * drawnSize - markFrom)); }
vec4 markedBy(sampler2D marks) { return marked > 0.5 ? texelFetch(marks, markPlace(), 0) : vec4(0.0); }

/** How burnt a place is: its edge is uneven, and it heals in webs. */
float burntAt(vec3 mm, float burnt) { return burnt <= 0.0 ? 0.0 : smoothstep(0.3, 0.62, burnt + 0.55 * (clouds(mm * 0.13 + 4.0) - 0.5) * smoothstep(0.0, 0.3, burnt)); }
/** The webs of burnt skin: 1 on their strands. */
float webAt(vec3 mm) {
  vec3 bent = mm + 5.0 * (vec3(noise(mm * 0.12), noise(mm * 0.12 + 30.0), noise(mm * 0.12 + 60.0)) - 0.5);
  float wide = 1.0 - abs(noise(bent * 0.13) * 2.0 - 1.0);
  float fine = 1.0 - abs(noise(bent * 0.31 + 17.0) * 2.0 - 1.0);
  return smoothstep(0.5, 1.0, wide) * 0.75 + smoothstep(0.55, 1.0, fine) * 0.4;
}
/** The drops on wet skin: how high each stands (0 to 1). */
float dropsAt(vec3 mm, float wet) {
  if (wet < 0.52) return 0.0;
  float many = smoothstep(0.52, 1.0, wet);
  float high = 0.0;
  for (int layer = 0; layer < 2; layer++) {
    vec3 found = spots(mm * (layer == 0 ? 0.24 : 0.46) + 31.0 * float(layer));
    float own = fract(found.z * 23.0);
    float reach = mix(0.16, 0.4, own * own);
    float round = found.x / reach;
    if (fract(found.z * 7.0) < 0.3 + 0.6 * many && round < 1.0) high = max(high, sqrt(1.0 - round * round) * (0.5 + 0.5 * own));
  }
  return high;
}
`;
