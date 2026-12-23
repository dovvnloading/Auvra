import { AGE_PIECES } from './ageLines';
import { MOST_STROKES } from './detail';
import { PUPIL_SHAPES, fantasySkin } from './fantasyShaders';
import { MARKED } from './markShaders';
import { naturalSkin } from './naturalSkin';
import { MOST_HOLES } from './piercedSkin';

/**
 * The shaders the skin and eye painter (skinPainter.ts) draws with. Skin is painted by where each texel is on the body,
 * not where it is in the picture, so nothing breaks at the picture's seams: places are the unshaped body's own
 * (decimetres, Y up, facing +Z), where the mouth is always at the same height whatever the character's build. Sizes of
 * pores and lines are in millimetres.
 */

export const HEAD = /* glsl */ `#version 300 es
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

/**
 * Goes over a cell and the 26 round it. A loop whose end is written out is unrolled when a shader is prepared, and with
 * dozens of them that takes most of a minute: `cells`, always 27, keeps it a loop.
 */
export const EACH_NEIGHBOUR = 'for (int near = 0; near < cells; near++) { int x = near % 3 - 1; int y = (near / 3) % 3 - 1; int z = near / 9 - 1;';

/** `grainTable`, `scatterTable` and `cells` are set by the painter for every shader that has them (skinPainter.ts). */
export const TOOLS = /* glsl */ `
/** Chance numbers, one to a cell and repeating every 64 cells: grainTable has a cell's and those of the next ones across and up, scatterTable three that have nothing to do with each other. */
uniform highp sampler3D grainTable;
uniform highp sampler3D scatterTable;
uniform int cells;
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
/** As chance, but looked up: much the quicker, and alike every 64 cells. */
vec3 scattered(vec3 cell) { return texelFetch(scatterTable, ivec3(cell) & 63, 0).xyz; }

/** Smooth noise, 0 to 1. */
float noise(vec3 p) {
  vec3 cell = floor(p);
  vec3 t = p - cell;
  t = t * t * (3.0 - 2.0 * t);
  ivec3 at = ivec3(cell) & 63;
  vec4 corners = mix(texelFetch(grainTable, at, 0), texelFetch(grainTable, ivec3(at.xy, (at.z + 1) & 63), 0), t.z);
  vec2 row = mix(corners.xy, corners.zw, t.y);
  return mix(row.x, row.y, t.x);
}
float clouds(vec3 p) { return (noise(p) + 0.5 * noise(p * 2.03 + 7.1) + 0.25 * noise(p * 4.1 + 3.7)) / 1.75; }

/** Scattered points: how far the nearest is and the next nearest, and a number of its own for the nearest. */
vec3 spots(vec3 p) {
  vec3 cell = floor(p);
  vec3 found = vec3(9.0, 9.0, 0.0);
  ${EACH_NEIGHBOUR}
    vec3 there = cell + vec3(x, y, z);
    vec3 own = scattered(there);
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

/** Where a place on the head is in the picture of the scalp: as scalpPlace in scalp.ts. */
vec2 scalpPlace(vec3 place) {
  vec3 way = normalize(place - vec3(0.0, 7.5, 0.55));
  float round = acos(clamp(way.y, -1.0, 1.0)) / 5.6;
  return 0.5 + way.xz / max(length(way.xz), 1e-5) * round;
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

/** Where hair grows on the face. */
const GROWTH = /* glsl */ `
/** How fully stubble and a beard cover each part of the face, as beardParts has them. */
uniform vec3 stubbleUpper;
uniform vec3 stubbleLower;
uniform vec3 beardUpper;
uniform vec3 beardLower;
float rises(float from, float to, float at) { return smoothstep(from, to, at); }
float within(float low, float high, float soft, float at) { return rises(low - soft, low + soft, at) * (1.0 - rises(high - soft, high + soft, at)); }

/** How fully the parts of a beard cover a place: the rule of beardCover in detail.ts, by which hair is grown. Change both. */
float beardCover(vec3 upper, vec3 lower, vec3 place) {
  if (place.y < 5.8 || place.y > 7.4 || place.z < 0.45) return 0.0;
  float side = abs(place.x);
  float bow = max(0.0, 1.0 - pow(side / 0.268, 2.0));
  float lipTop = 6.612 + 0.1 * pow(bow, 0.8) - 0.013 * exp(-pow(side / 0.03, 2.0));
  float lipBottom = 6.612 - 0.124 * pow(bow, 0.62);
  float offLips = place.z > 1.2 && side < 0.29 ? max(rises(lipTop, lipTop + 0.022, place.y), 1.0 - rises(lipBottom - 0.035, lipBottom - 0.005, place.y)) : 1.0;
  float front = rises(1.08, 1.26, place.z);
  float under = max(6.1, 6.66 - (place.z - 0.62) * 0.92);
  float throat = rises(under - 0.2, under + 0.02, place.y);
  float cheekLine = 6.95 - 0.21 * rises(0.82, 1.36, place.z);
  float ear = 0.56 + 0.08 * rises(6.74, 6.88, place.y);
  float forward = rises(ear, ear + 0.1, place.z);
  float below = 6.825 - 0.125 * pow(side / 0.3, 2.0);
  float chinLine = 6.44 + 0.075 * exp(-pow(side / 0.07, 2.0)) + 0.16 * upper.y * rises(0.22, 0.36, side);
  float moustache = front * rises(lipTop, lipTop + 0.02, place.y) * (1.0 - rises(below - 0.05, below + 0.005, place.y)) * (1.0 - rises(0.26, 0.37, side));
  float corners = front * rises(0.25, 0.33, side) * (1.0 - rises(0.35, 0.48, side)) * within(6.34, 6.68, 0.08, place.y);
  float chin = rises(0.96, 1.12, place.z) * (1.0 - rises(chinLine - 0.07, chinLine + 0.025, place.y)) * (1.0 - rises(0.26, 0.46, side)) * throat;
  float jaw = forward * throat * (1.0 - rises(under + 0.12, under + 0.3, place.y));
  float cheeks = forward * throat * (1.0 - rises(cheekLine - 0.2, cheekLine + 0.03, place.y)) * rises(0.25, 0.4, side);
  float sideburns = forward * (1.0 - rises(0.78, 0.9, place.z)) * within(under + 0.1, 7.27, 0.06, place.y) * rises(0.5, 0.6, side);
  vec3 above = upper * vec3(moustache, corners, chin);
  vec3 beside = lower * vec3(jaw, cheeks, sideburns);
  return offLips * max(max(max(above.x, above.y), above.z), max(max(beside.x, beside.y), beside.z));
}
`;

/** What moles, freckles and scars are where, for the steps that raise them and that colour them. */
const MARKS = /* glsl */ `
uniform float moles;
uniform float arrangement;
/** Scars' strokes, each from one place to another across the front of the face, and how wide each is at both ends. */
uniform vec4 strokes[${MOST_STROKES}];
uniform vec2 widths[${MOST_STROKES}];
uniform float strokeCount;

/** Where to look for a place's marks (mm): every arrangement has its own. */
vec3 arranged(vec3 mm) { return mm + arrangement * vec3(911.0, 530.0, 377.0); }

/** A mole: 1 over it, and how dark it is. They are far apart, and few are large. */
vec2 moleAt(vec3 mm) {
  vec3 found = vec3(0.0);
  float cover = 0.0;
  float dark = 0.0;
  vec3 at = mm / 17.0;
  vec3 cell = floor(at);
  ${EACH_NEIGHBOUR}
    vec3 there = cell + vec3(x, y, z);
    vec3 own = chance(there + 90.0);
    vec3 more = chance(there + 190.0);
    if (more.x > moles * 0.55) continue;
    float size = mix(0.45, 1.5, more.y * more.y * more.y);
    float away = length((there + own - at) * 17.0) / size;
    float here = 1.0 - smoothstep(0.55, 1.1, away + 0.3 * (noise(mm * 1.7) - 0.5));
    if (here > cover) { cover = here; dark = 0.55 + 0.45 * more.z; }
  }
  return vec2(cover, dark);
}

/** A scar: how deep in its groove a place is, and how much of it is scarred skin round that. */
vec2 scarAt(vec3 place) {
  if (strokeCount < 0.5 || place.z < 0.6 || place.y < 6.0) return vec2(0.0);
  // No cut is a ruled line.
  vec2 at = place.xy + 0.016 * (vec2(noise(place * 13.0), noise(place * 13.0 + 40.0)) - 0.5) + 0.006 * (vec2(noise(place * 60.0), noise(place * 60.0 + 9.0)) - 0.5);
  vec2 found = vec2(0.0);
  for (int stroke = 0; stroke < int(strokeCount + 0.5); stroke++) {
    vec2 from = strokes[stroke].xy;
    vec2 way = strokes[stroke].zw - from;
    float along = clamp(dot(at - from, way) / dot(way, way), 0.0, 1.0);
    float away = length(at - from - way * along);
    // Wider at its middle than its ends, and uneven all along.
    float width = mix(widths[stroke].x, widths[stroke].y, along) * (0.45 + 1.0 * noise(place * 26.0 + float(stroke) * 7.0));
    found = max(found, vec2(1.0 - smoothstep(0.1, 0.7, away / width), 1.0 - smoothstep(0.7, 1.7, away / width)));
  }
  return found;
}
`;

/** What piercing does to the skin round each hole, for every step. */
const HOLES = /* glsl */ `
/** Each hole's place on the body, and how wide it is (mm from its middle to its edge). */
uniform vec4 holes[${MOST_HOLES}];
/** How far what sits on each reaches (mm; 0 for nothing), how sore it is, 1 where weight has drawn it out downwards or 2 for no hole but the dark behind a stretched lobe, and a number of its own. */
uniform vec4 holeKinds[${MOST_HOLES}];
uniform float holeCount;

/** How much of a place is inside a hole and how dark it is in there, how far the skin stands out (mm), how much light gets there, how sore it is, how much of it is healed skin round a hole, and how much is dried blood. */
struct Pierced { float inside; float dark; float height; float light; float sore; float healed; float crust; };

/** 1 where a value is \`middle\`, falling away over about \`width\` either side. */
float ridge(float at, float middle, float width) { float off = (at - middle) / width; return exp(-off * off); }

Pierced piercedAt(vec3 place, float texel) {
  Pierced here = Pierced(0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0);
  for (int at = 0; at < int(holeCount + 0.5); at++) {
    vec3 off = (place - holes[at].xyz) * 100.0;
    vec4 kind = holeKinds[at];
    float furthest = holes[at].w + kind.x * 1.3 + 5.5;
    if (dot(off, off) > furthest * furthest) continue;
    // No finer than the picture can hold.
    float wide = max(holes[at].w, texel * 1.25);
    float fresh = kind.y;
    if (kind.z > 1.5) {
      float shade = 1.0 - smoothstep(0.1, 1.0, length(off) / holes[at].w);
      here.dark = max(here.dark, 0.5 * shade * shade);
      here.light = min(here.light, 1.0 - 0.75 * shade);
      continue;
    }
    off.y = off.y > 0.0 ? off.y : off.y / (1.0 + 0.6 * kind.z);
    // No hole in skin is a true circle.
    float uneven = noise(place * 70.0 + kind.w * 3.0);
    float away = length(off) * (1.0 + 0.3 * (uneven - 0.5));
    float rings = away / wide;
    float soft = max(0.18, 0.8 * texel / wide);
    float hole = 1.0 - smoothstep(0.86 - soft, 0.86 + soft, rings);
    // Light comes from above: the upper wall is dark and the lower one catches some.
    float below = length(off - vec3(0.0, 0.3 * wide, 0.0)) / wide;
    float dark = hole * (1.0 - smoothstep(0.3, 1.0, below));
    // The skin turns in towards a hole over about a millimetre.
    float dip = ridge(away, 0.0, wide + 0.55);
    float lip = ridge(away, wide + 0.55, 0.5);
    float swollen = fresh * ridge(away, 0.0, wide + 2.4);
    here.inside = max(here.inside, hole);
    here.dark = max(here.dark, dark);
    // Where the picture is coarse, steep sides would only glitter.
    float held = mix(1.0, 0.4, smoothstep(0.12, 0.34, texel));
    here.height += held * (-min(wide, 0.8) * (0.75 * dip + 0.5 * hole) + (0.12 + 0.1 * fresh) * lip) + 0.45 * swollen;
    // Little light reaches into a hole or its dip, and what sits on the skin shades it all round.
    float under = kind.x > 0.0 ? 1.0 - mix(0.22, 0.6, smoothstep(0.9, 1.8, kind.x)) * (1.0 - smoothstep(kind.x * 0.6, kind.x * 1.25 + 0.7, away)) : 1.0;
    here.light = min(here.light, (1.0 - 0.6 * hole - 0.32 * dark) * (1.0 - 0.45 * dip) * under);
    here.sore = max(here.sore, fresh * (1.0 - smoothstep(wide * 0.7, wide + 4.6, away)) * (0.65 + 0.6 * uneven));
    here.healed = max(here.healed, (1.0 - 0.7 * fresh) * ridge(away, wide + 0.3, 0.75));
    here.crust = max(here.crust, smoothstep(0.45, 1.0, fresh) * lip * smoothstep(0.42, 0.62, noise(place * 190.0 + kind.w)));
  }
  return here;
}
`;

/**
 * What the skin is like up close: red is how far it stands out (millimetres), green how rough it is, blue how deep in a
 * pore it is, alpha how deep in a line of age. Later steps read this.
 */
export const RELIEF_FRAGMENT = /* glsl */ `${HEAD}
in vec2 vUv;
in vec3 vPlace;
in float vOpenness;
uniform sampler2D skin;
uniform vec4 window;
/** 0 for the young, 1 for the old. */
uniform float old;
/** 1 where the scalp is seen between hair, which takes its shine away. */
uniform float haired;
/** How wet the lips are. */
uniform float gloss;
/** The lines age draws (ageLines.ts): each piece's ends, then how deep at either end, how wide (below 0 for the last of its line) and from what age. */
uniform vec4 ageEnds[${AGE_PIECES}];
uniform vec4 ageForms[${AGE_PIECES}];
out vec4 result;
${TOOLS}${MARKS}${HOLES}${MARKED}${naturalSkin(EACH_NEIGHBOUR)}${fantasySkin(EACH_NEIGHBOUR)}
/** What lines of age do here: how far the skin stands in or out (mm), and how deep in a line it is, 0 to 1. */
vec2 agedAt(vec3 place, vec3 mm) {
  if (old < 0.02 || place.y < 5.2 || place.z < 0.25 || place.y > 8.0) return vec2(0.0);
  // No line is drawn with a ruler, nor the same on both sides.
  vec2 at = place.xy + 0.036 * (vec2(noise(place * 2.7), noise(place * 2.7 + 40.0)) - 0.5) + 0.008 * (vec2(noise(place * 13.0 + 3.0), noise(place * 13.0 + 9.0)) - 0.5);
  at.x = abs(at.x);
  float height = 0.0;
  float within = 0.0;
  float nearest = 9.0;
  float deep = 0.0;
  for (int piece = 0; piece < ${AGE_PIECES}; piece++) {
    vec4 ends = ageEnds[piece];
    vec4 form = ageForms[piece];
    vec2 way = ends.zw - ends.xy;
    float along = clamp(dot(at - ends.xy, way) / dot(way, way), 0.0, 1.0);
    float away = length(at - ends.xy - way * along);
    if (away < nearest) { nearest = away; deep = mix(form.x, form.y, along); }
    if (form.z > 0.0) continue;
    // Every line comes in slowly, and is deeper here and shallower there along its way.
    float uneven = noise(mm * 0.085 + float(piece) * 7.0);
    float depth = deep * smoothstep(form.w, form.w + 0.6, old) * mix(0.3, 1.15, smoothstep(0.15, 0.7, uneven));
    float off = nearest / (-form.z * mix(0.75, 1.2, uneven));
    float groove = exp(-off * off);
    height += depth * (0.42 * exp(-pow((off - 2.3) / 1.3, 2.0)) - groove);
    within = max(within, groove * smoothstep(0.0, 0.42, depth));
    nearest = 9.0;
  }
  return vec2(height, within);
}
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
  height += (here - around) * mix(2.2, 1.9, old) * (1.0 - scalp) * (1.0 - lips * 0.8);
  vec2 aged = agedAt(vPlace, mm) * (1.0 - scalp) * (1.0 - lips);
  height += aged.x;
  // Old lips crease the skin round them too.
  float rim = smoothstep(-0.085, -0.02, lipDepth(vPlace)) * (1.0 - lips) * step(1.2, vPlace.z) * smoothstep(0.4, 1.0, old);
  height -= 0.17 * rim * (1.0 - smoothstep(0.0, 0.34, abs(noise(vec3(mm.x * 0.62, mm.y * 0.09, 3.0)) * 2.0 - 1.0)));
  // Short hair roots.
  height += 0.05 * (noise(mm * vec3(1.6)) - 0.5) * scalp * shown(1.6, texel);

  float rough = mix(0.56, 0.52, face);
  rough = mix(rough, 0.38, oil);
  rough = mix(rough, 0.46, lid);
  rough = mix(rough, 0.34 + 0.12 * (1.0 - smoothstep(0.0, 0.4, crease)), lips);
  rough = mix(rough, haired > 0.5 ? 0.95 : 0.7, scalp);
  rough += 0.09 * (clouds(mm * 0.35 + 21.0) - 0.5) + 0.14 * pit + 0.05 * old;
  rough = mix(rough, 0.2, lips * gloss);

  // Veins and sinews, the crossed creases of old arms and hands, stretch marks, and nails (naturalSkin.ts).
  vec3 at = oneSide(vPlace);
  Limb limb = limbAt(at);
  height += 0.95 * veinsAt(at, limb).x + 0.95 * sinewsAt(at, limb);
  float aging = smoothstep(0.3, 1.0, old) * max(limb.arm, limb.leg);
  if (aging > 0.0) {
    vec3 q = mm - limb.way * dot(mm, limb.way) * 0.35;
    height -= 0.16 * aging * (1.0 - smoothstep(0.0, 0.3, abs(noise(q * 0.42) * 2.0 - 1.0))) * shown(0.42, texel);
    height -= 0.12 * aging * (1.0 - smoothstep(0.0, 0.3, abs(noise(q * 0.21 + 30.0) * 2.0 - 1.0)));
  }
  float stretched = stretchedAt(at, limb);
  height -= 0.2 * stretched;
  rough = mix(rough, 0.42, 0.6 * stretched);
  // Scales, and cracks that go into the skin (fantasyShaders.ts).
  if (scaled.x > 0.0) {
    vec3 scale = scaleAt(vPlace, texel);
    height = mix(height, 0.35 * height + min(0.95, 0.075 * scaled.y) * (scale.y - 0.5), scale.x);
    rough = mix(rough, mix(mix(0.6, 0.2, scaled.z), 0.7, 1.0 - smoothstep(0.0, 0.5, scale.y)), scale.x);
    pit *= 1.0 - scale.x;
  }
  if (patternForm.x > 5.5) height -= 0.5 * patternAt(vPlace, at, limb);
  // Thick folds round the roots of horns.
  if (rootCount > 0.0) {
    vec2 horn = besideHorn(at);
    if (horn.x > 0.0) height += horn.x * (0.3 * sin(horn.y * 15.0 + 9.0 * noise(mm * 0.16)) + 0.9 * (noise(mm * 0.42) - 0.5) + 0.45 * (noise(mm * 1.3) - 0.5));
  }
  vec2 nail = nailAt(at);
  height = mix(height, 0.12 * polish.a, nail.x);
  rough = mix(rough, mix(0.4, 0.2, polish.a), nail.x);

  // Moles stand up a little. A scar is a smooth groove between two low ridges, without pores or lines.
  if (moles > 0.0) height += 0.16 * moleAt(arranged(mm)).x;
  vec2 scar = scarAt(vPlace);
  height = mix(height, 0.0, 0.8 * scar.y) + 0.12 * scar.y * (1.0 - scar.x) - 0.3 * scar.x;
  rough = mix(rough, 0.4, 0.8 * scar.y);
  // What was put on the skin by hand (markShaders.ts).
  float wet = sweatAt(at, limb);
  if (marked > 0.5) {
    vec4 flesh = markedBy(markFlesh);
    wet = max(wet, flesh.a);
    vec4 under = markedBy(markTone);
    float coat = markedBy(markCoat).a;
    if (flesh.r > 0.0) {
      height = mix(height, 0.0, 0.85 * flesh.r) + flesh.r * (0.78 + 0.4 * (noise(mm * 0.33) - 0.5) + 0.12 * noise(mm * 0.9));
      rough = mix(rough, 0.36, 0.8 * flesh.r);
    }
    if (flesh.g > 0.0) {
      // Its edges are drawn up a little round it.
      height = mix(height, 0.0, 0.7 * flesh.g) - 0.75 * flesh.g * flesh.g + 0.5 * flesh.g * (1.0 - flesh.g);
      rough = mix(rough, 0.42, 0.6 * flesh.g);
    }
    float burnt = burntAt(mm, flesh.b);
    if (burnt > 0.0) {
      float web = webAt(mm);
      height = mix(height, 0.25 * height, burnt) + burnt * (0.8 * web + 0.5 * (clouds(mm * 0.1 + 90.0) - 0.5) - 0.15);
      rough = mix(rough, 0.33 + 0.22 * noise(mm * 0.3 + 12.0) - 0.05 * web, 0.9 * burnt);
    }
    height += 0.34 * under.b * under.b;
    // Paint and dirt fill the skin's lines and have no shine of their own.
    height *= 1.0 - 0.45 * coat;
    rough = mix(rough, 0.74, coat);
  }
  if (wet > 0.0) {
    float drop = dropsAt(mm, wet) * shown(0.3, texel);
    height = mix(height, 0.5 * height, 0.7 * wet) + 0.55 * drop;
    rough = mix(rough, 0.2, max(drop, smoothstep(0.0, 0.7, wet) * (0.82 + 0.18 * noise(mm * 0.2 + 8.0))));
  }
  float grime = grimeAt(at, mm, limb);
  height *= 1.0 - 0.35 * grime;
  rough = mix(rough, 0.78, grime * (1.0 - 0.6 * wet));
  // Healed skin round a piercing is smooth, and swollen skin is drawn tight.
  Pierced pierced = piercedAt(vPlace, texel);
  height = mix(height, 0.0, 0.7 * max(pierced.healed, pierced.inside)) + pierced.height;
  rough = mix(mix(rough, 0.4, 0.5 * pierced.healed + 0.35 * min(1.0, pierced.sore)), mix(0.55, 0.85, pierced.dark), max(pierced.crust, pierced.inside));
  result = vec4(height, clamp(rough, 0.2, 0.95), pit, aged.y);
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
${TOOLS}${GROWTH}${HOLES}
void main() {
  vec4 here = texture(relief, (vUv - window.xy) / window.zw);
  float open = pow(clamp(vOpenness * 1.08, 0.0, 1.0), 1.7);
  // Light goes through lips, so they are never as dark where they meet as their shape alone would have them.
  open = mix(open, 0.35 + 0.65 * open, lipShare(vPlace));
  // Nor does skin that is shut in shine: what light there is comes to it off other skin.
  float shine = smoothstep(0.08, 0.6, open);
  // Skin under hair is in its shade, and does not shine.
  float bearded = beardCover(beardUpper, beardLower, vPlace);
  float hairy = max(bearded, 0.7 * beardCover(stubbleUpper, stubbleLower, vPlace));
  vec3 mm = vPlace * 100.0;
  open *= piercedAt(vPlace, max(length(dFdx(mm)), length(dFdy(mm)))).light;
  result = vec4(open * (1.0 - 0.35 * here.b) * (1.0 - 0.3 * here.a) * (1.0 - 0.5 * bearded), mix(1.0, mix(here.g, 0.95, hairy), shine), 0.0, 1.0);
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
/** Where hair grows on the scalp, seen from above and unrolled about the crown, for a style with a hairline or partings of its own. */
uniform sampler2D scalpMap;
uniform float mapped;
/** 0 the lightest skin, 1 the darkest. */
uniform float tone;
/** 0 for the young, 1 for the old. */
uniform float old;
uniform float flush;
uniform float freckles;
/** The beard's own colour, in linear light. */
uniform vec3 beardColour;
/** Make-up: each colour in linear light, then how much of it. */
uniform vec4 lipstick;
uniform vec4 eyeshadow;
uniform vec4 blush;
uniform float eyeliner;
out vec4 result;
${TOOLS}${MARKS}${GROWTH}${HOLES}${MARKED}${naturalSkin(EACH_NEIGHBOUR)}${fantasySkin(EACH_NEIGHBOUR)}
/** A patch of forehead, in the picture: plain skin, to stand in for the painted scalp. */
const vec2 FOREHEAD = vec2(0.795, 0.5176);

/** Freckles about this far apart (mm), of which thick says how many there are: how much of one is here. */
float freckleAt(vec3 mm, float apart, float seed, float thick) {
  vec3 at = mm / apart + seed;
  vec3 found = spots(at);
  float own = fract(found.z * 31.0);
  float size = mix(0.26, 0.5, found.z);
  float there = smoothstep(size, size * 0.4, found.x + 0.2 * (noise(at * 4.0) - 0.5));
  return there * smoothstep(own - 0.12, own + 0.12, thick) * (0.4 + 0.6 * fract(found.z * 7.0));
}

/** The eye's opening: how far a place is above its upper edge and below its lower one, and how far across it is (-1 the inner corner, 1 the outer). */
vec3 eyeAt(vec3 place) {
  float x = abs(place.x);
  float across = (x - 0.305) / 0.137;
  float bow = max(0.0, 1.0 - across * across);
  float middle = mix(7.265, 7.29, clamp(across * 0.5 + 0.5, 0.0, 1.0));
  return vec3(place.y - middle - 0.05 * pow(bow, 0.6), middle - 0.04 * pow(bow, 0.7) - place.y, across);
}
void main() {
  vec3 mm = vPlace * 100.0;
  vec3 colour = toLinear(texture(skin, vUv).rgb);
  vec2 near = texture(relief, (vUv - window.xy) / window.zw).ba;
  float pit = near.x;
  float lips = lipShare(vPlace);

  // The scalp: the stored pictures have stubble of one colour painted on. Its light and dark is kept, in the hair's colour.
  float scalp = scalpShare(vPlace);
  vec3 plain = toLinear(textureLod(skin, FOREHEAD, 5.0).rgb);
  // The lining of the mouth, whose place in the pictures is that in mouth.ts, is flesh whatever the skin is.
  bool lining = vUv.x > 0.755 && vUv.y > 0.855 && vPlace.y > 6.0;
  if (dyed.a > 0.0 && !lining) {
    // No skin is dyed evenly: here and there it is a little warmer, colder or darker.
    vec3 dye = dyed.rgb * (1.0 + 0.3 * (vec3(clouds(mm * 0.03 + 41.0), clouds(mm * 0.03 + 61.0), clouds(mm * 0.03 + 81.0)) - 0.5));
    colour = mix(colour, dyedSkin(colour, plain, dye, mix(0.55, 0.3, lips)), dyed.a);
    plain = mix(plain, dyed.rgb, dyed.a);
  }
  vec3 stored = colour;
  float stubble = clamp(1.0 - lightOf(colour) / max(lightOf(plain), 1e-3), 0.0, 1.0);
  float grown = clamp((0.45 + 1.1 * stubble) * roots, 0.0, 1.0)
    // The skin shows between pale roots, which stand out from it far less than dark ones.
    * mix(1.0, 0.3, smoothstep(0.1, 0.6, lightOf(hairColour)));
  // A bare scalp has seen more sun than the forehead below it.
  vec3 bare = plain * mix(vec3(1.0), vec3(0.86, 0.79, 0.76), 0.5 + 0.5 * clouds(mm * 0.07 + 5.0));
  colour = mix(colour, mix(bare, hairColour, grown), scalp);
  float covered = scalp * grown;
  if (mapped > 0.5) {
    colour = mix(stored, bare, scalp);
    // Cut short it is dots, and where it is cut to the skin only the shadow of them.
    vec2 at = scalpPlace(vPlace);
    float here = vPlace.y > 6.4 ? textureLod(scalpMap, at, 0.0).r : 0.0;
    // Partings lie in the shade of the hair beside them.
    colour *= mix(1.0, 0.62, scalp * smoothstep(0.25, 0.75, textureLod(scalpMap, at, 5.0).r));
    float dots = noise(mm * 1.9) * 0.6 + noise(mm * 0.9 + 11.0) * 0.4;
    covered = clamp(here * mix(0.5 + 0.9 * dots, 1.0, here), 0.0, 1.0) * mix(1.0, 0.6, smoothstep(0.1, 0.6, lightOf(hairColour)));
    // The thicker it stands, the more it shades itself.
    colour = mix(colour, hairColour * mix(1.0, 0.5, here), covered);
  }

  // Skin is never one colour: patches a little darker or redder, down to freckle size.
  float patchy = clouds(mm * 0.11);
  float speckled = clouds(mm * 0.75 + 31.0);
  float skinOnly = (1.0 - covered) * (1.0 - 0.6 * lips);
  float uneven = weather.w;
  colour *= 1.0 + skinOnly * (mix(0.06, 0.2, uneven) * (patchy - 0.5) + mix(0.1, 0.24, uneven) * (speckled - 0.5));
  // Broader still, some of it is yellower and some of it redder: thin skin over blood, or thick skin over none.
  float broad = clouds(mm * 0.034 + 9.0) - 0.5;
  colour *= mix(vec3(1.0), broad > 0.0 ? vec3(1.01, 0.78, 0.76) : vec3(0.97, 0.97, 0.78), skinOnly * uneven * min(1.0, abs(broad) * 3.2) * (1.0 - 0.45 * tone));
  float blood = clouds(mm * 0.3 + 57.0);
  float red = skinOnly * (flush * flushShare(vPlace) * (0.55 + 0.9 * blood) + 0.22 * (blood - 0.45)) * (1.0 - 0.55 * tone);
  colour *= mix(vec3(1.0), vec3(1.05, 0.80, 0.78), clamp(red, -0.5, 1.0));
  colour *= 1.0 - 0.16 * pit;
  // Less light gets out of a line than out of the skin beside it, and what does is redder.
  colour *= mix(vec3(1.0), mix(vec3(0.78, 0.63, 0.58), vec3(0.7, 0.62, 0.6), tone), 0.5 * near.y);

  // Arms and legs: what the sun has reached, knuckles and elbows, veins, and the spots of age.
  vec3 at = oneSide(vPlace);
  Limb limb = limbAt(at);
  // Paler below, patterned and scaled (fantasyShaders.ts).
  if (!lining) {
    float shade = clamp(lightOf(colour) / max(lightOf(plain), 1e-3), 0.3, 1.6);
    if (paler > 0.0) colour = mix(colour, mix(plain, vec3(0.78, 0.68, 0.52), 0.62) * shade, 0.92 * paler * skinOnly * (1.0 - 0.75 * lips) * smoothstep(0.75, 0.15, upperSide(at, limb) + 0.25 * (patchy - 0.5)));
    if (patterned.a > 0.0) colour = mix(colour, patterned.rgb * mix(1.0, shade, 0.8), patternAt(vPlace, at, limb) * (1.0 - (patternForm.x < 3.5 ? 0.75 : 0.1) * lips) * (1.0 - covered));
    if (scaled.x > 0.0) {
      vec3 scale = scaleAt(vPlace, max(length(dFdx(mm)), length(dFdy(mm))));
      vec3 own = mix(colour, mix(scaleColour.rgb, colour, 0.18) * mix(1.0, shade, 0.5), scaleColour.a) * mix(0.74, 1.24, scale.z);
      // Dark between them, and lightest along the far edge of each.
      colour = mix(colour, own * mix(0.36, 1.12, smoothstep(0.05, 0.95, scale.y)), scale.x * (1.0 - covered));
    }
  }
  if (rootCount > 0.0) {
    vec2 horn = besideHorn(at);
    if (horn.x > 0.0) colour *= mix(vec3(1.0), mix(vec3(0.6, 0.42, 0.37), vec3(0.5, 0.46, 0.46), tone) * (0.7 + 0.6 * noise(mm * 0.6)), 0.8 * horn.x * horn.x);
  }
  if (weather.x > 0.0) colour *= mix(vec3(1.0), mix(vec3(0.73, 0.53, 0.41), vec3(0.68, 0.62, 0.6), tone), clamp(weather.x * sunnedAt(at, limb), 0.0, 1.0) * skinOnly);
  float joint = jointsAt(at, limb) * worn.x * (0.75 + 0.5 * blood);
  colour *= mix(vec3(1.0), mix(vec3(0.99, 0.7, 0.67), vec3(0.6, 0.55, 0.55), tone), clamp(joint, 0.0, 1.0));
  vec2 vein = veinsAt(at, limb);
  colour *= mix(vec3(1.0), mix(vec3(0.6, 0.82, 0.88), vec3(0.7, 0.76, 0.86), tone), 0.8 * vein.y);
  if (old > 0.25) {
    float where = limb.arm * smoothstep(0.9, 1.6, limb.along) * smoothstep(-0.3, 0.4, backOfArm(limb)) + 0.6 * smoothstep(6.7, 7.4, vPlace.y) * smoothstep(0.35, 0.65, at.x) * (1.0 - scalp);
    float spotted = max(freckleAt(mm, 8.5, 210.0, where * smoothstep(0.25, 1.0, old) * 0.42), 0.8 * freckleAt(mm, 5.0, 260.0, where * smoothstep(0.25, 1.0, old) * 0.4));
    colour *= mix(vec3(1.0), mix(vec3(0.7, 0.5, 0.37), vec3(0.55, 0.47, 0.44), tone), 0.8 * spotted * skinOnly);
  }
  float stretched = stretchedAt(at, limb);
  colour = mix(colour, mix(plain * vec3(1.12, 0.94, 0.95), plain * vec3(1.45, 1.3, 1.28), tone), (0.4 + 0.25 * noise(mm * 0.9)) * stretched);

  // Freckles: most over the nose and cheeks, fewer on the forehead, shoulders and arms.
  if (freckles > 0.0) {
    vec3 at = oneSide(vPlace);
    float where = clamp(oval(at, vec3(0.3, 7.04, 1.35), vec3(0.42, 0.3, 0.8)) * 1.5 + oval(vPlace, vec3(0.0, 7.08, 1.6), vec3(0.3, 0.32, 0.5))
      + 0.45 * oval(vPlace, vec3(0.0, 7.6, 1.4), vec3(0.7, 0.45, 0.9)) + 0.3 * smoothstep(6.0, 6.3, vPlace.y)
      + 0.7 * smoothstep(3.6, 5.2, vPlace.y) * (1.0 - smoothstep(5.8, 6.2, vPlace.y)) * smoothstep(0.6, 1.6, abs(vPlace.x)) + 0.35 * smoothstep(2.4, 3.4, abs(vPlace.x)), 0.0, 1.0);
    // They come in drifts: where it is thin, only the darkest show.
    vec3 own = arranged(mm);
    // Palms have none.
    where *= 1.0 - limb.arm * smoothstep(1.9, 2.1, limb.along) * smoothstep(0.35, -0.05, backOfArm(limb));
    float thick = where * (0.35 + 0.9 * clouds(own * 0.12 + 71.0)) * (0.35 + 0.95 * freckles);
    float spotted = max(max(freckleAt(own, 4.4, 5.0, thick), freckleAt(own, 3.1, 60.0, thick)), 0.8 * freckleAt(own, 2.0, 130.0, thick));
    spotted *= skinOnly * (0.6 + 0.4 * freckles) * min(1.0, freckles * 4.0);
    colour *= mix(vec3(1.0), mix(vec3(0.66, 0.44, 0.31), vec3(0.5, 0.42, 0.4), tone), spotted);
  }
  if (moles > 0.0) {
    vec2 mole = moleAt(arranged(mm));
    colour = mix(colour, colour * vec3(0.34, 0.22, 0.17), mole.x * mole.y * skinOnly);
  }

  // Healed skin has no colour of its own left but a little blood: paler than light skin was, and pinker than dark.
  vec2 scar = scarAt(vPlace);
  if (scar.y > 0.0) {
    vec3 healed = mix(plain * vec3(1.1, 0.95, 0.93), plain * vec3(1.35, 1.2, 1.15), tone);
    vec3 beside = colour * mix(vec3(0.98, 0.84, 0.82), vec3(0.8, 0.74, 0.74), tone);
    colour = mix(colour, mix(beside, healed, smoothstep(0.1, 0.8, scar.x)), scar.y * (0.55 + 0.35 * noise(mm * 0.4)));
  }

  // What was put on it by hand and is of the skin (markShaders.ts).
  vec4 flesh = markedBy(markFlesh);
  if (marked > 0.5) {
    vec4 under = markedBy(markTone);
    // How light the skin is here against plain skin: its own light and dark is kept by whatever recolours it.
    float shade = clamp(lightOf(colour) / max(lightOf(plain), 1e-3), 0.3, 1.6);
    if (under.r > 0.0) {
      // Skin without its colour, in patches with an uneven edge.
      float ragged = 1.1 * (clouds(mm * 0.13 + 14.0) - 0.5) + 0.35 * (noise(mm * 0.75) - 0.5);
      float bare = smoothstep(0.4, 0.58, under.r + ragged * smoothstep(0.0, 0.3, under.r) * (1.0 - 0.55 * smoothstep(0.7, 1.0, under.r)));
      // Here and there a freckle of it is left.
      bare *= 1.0 - 0.85 * smoothstep(0.76, 0.84, noise(mm * 0.42 + 5.0));
      colour = mix(colour, vec3(0.74, 0.46, 0.36) * mix(1.0, shade, 0.5), 0.94 * bare);
    }
    if (under.g > 0.0) {
      // Blood under the skin: purple where there is most, going green and yellow at the edges as it clears.
      float deep = clamp(under.g * (0.72 + 0.56 * clouds(mm * 0.13 + 33.0)), 0.0, 1.0);
      vec3 old = mix(vec3(0.94, 0.86, 0.5), vec3(0.6, 0.62, 0.45), smoothstep(0.15, 0.45, deep));
      vec3 fresh = mix(vec3(0.5, 0.27, 0.4), vec3(0.3, 0.17, 0.33), smoothstep(0.6, 1.0, deep));
      colour *= mix(vec3(1.0), mix(old, fresh, smoothstep(0.35, 0.72, deep)), smoothstep(0.02, 0.4, under.g) * mix(0.95, 0.75, tone));
    }
    if (under.b > 0.0) colour *= mix(vec3(1.0), mix(vec3(0.4, 0.68, 0.84), vec3(0.5, 0.58, 0.72), tone), 0.8 * under.b);
    if (flesh.r > 0.0) {
      vec3 healed = mix(plain * vec3(1.08, 0.86, 0.84), plain * vec3(1.12, 0.92, 0.9), tone);
      colour = mix(colour, healed * (0.88 + 0.24 * noise(mm * 0.28)), 0.8 * flesh.r);
      // Pink where it meets the skin about it.
      colour *= mix(vec3(1.0), mix(vec3(1.02, 0.76, 0.74), vec3(0.74, 0.66, 0.66), tone), 4.0 * flesh.r * (1.0 - flesh.r) * 0.7);
    }
    if (flesh.g > 0.0) {
      vec3 healed = mix(plain * vec3(1.06, 0.84, 0.82), plain * vec3(0.72, 0.6, 0.6), tone);
      colour = mix(colour, healed * mix(vec3(1.0), vec3(0.72, 0.52, 0.5), flesh.g * flesh.g), 0.85 * flesh.g);
    }
    float burnt = burntAt(mm, flesh.b);
    if (burnt > 0.0) {
      float web = webAt(mm);
      vec3 raw = mix(plain * vec3(0.95, 0.6, 0.66), plain * vec3(1.0, 0.7, 0.8), tone);
      vec3 mended = mix(plain * vec3(1.1, 1.0, 1.06), plain * vec3(1.55, 1.45, 1.55), tone);
      vec3 mottled = mix(raw, mended, clamp(0.5 * web + 1.3 * (clouds(mm * 0.07 + 51.0) - 0.4), 0.0, 1.0));
      mottled *= mix(1.0, 0.6, smoothstep(0.52, 0.74, clouds(mm * 0.11 + 77.0)) * mix(0.35, 0.7, tone));
      colour = mix(colour, mottled, 0.92 * burnt);
    }
    vec4 ink = markedBy(markInk);
    if (ink.a > 0.0) {
      // Ink lies in the skin, under its clear outer layer: light goes through that, off the ink and out again, so ink
      // takes from the skin's own colour, and what is black is never quite black.
      vec3 dye = pow(ink.rgb / ink.a, vec3(2.0));
      vec3 inked = colour * min(dye / vec3(0.78, 0.55, 0.45), vec3(1.25)) * 0.93 + mix(vec3(0.0125, 0.0128, 0.0145), vec3(0.0065, 0.006, 0.0065), tone);
      colour = mix(colour, inked, ink.a * (0.965 + 0.035 * noise(mm * 0.8)));
    }
  }

  // Hair on arms, legs and chest: single hairs, in the colour of the head's.
  if (nature.y + nature.z > 0.0) {
    vec3 facing = normalize(cross(dFdx(vPlace), dFdy(vPlace)) + 1e-12);
    colour = mix(colour, mix(hairColour * 0.6, colour * 0.4, 0.25), bodyHairAt(at, limb, facing, max(length(dFdx(mm)), length(dFdy(mm)))));
  }
  // Nails: pink where they lie on flesh, paler at the root and past the fingertip, or whatever they are painted.
  vec2 nail = nailAt(at);
  if (nail.x > 0.0) {
    vec3 bed = mix(plain * vec3(1.1, 0.78, 0.76), plain * vec3(1.65, 1.2, 1.08), tone);
    vec3 horn = mix(vec3(0.78, 0.68, 0.58), plain * vec3(2.4, 2.3, 2.2), 0.55 * tone);
    // The free end follows the fingertip's curve; the pale half moon lies at the root.
    bed = mix(bed, horn, 0.8 * smoothstep(0.62, 0.7, nail.y) + 0.2 * smoothstep(-0.55, -0.72, nail.y));
    // The skin round it is a little darker where they meet.
    colour *= 1.0 - 0.18 * smoothstep(0.0, 0.5, nail.x) * (1.0 - nail.x);
    colour = mix(colour, mix(bed, polish.rgb, polish.a), nail.x * mix(0.82, 1.0, polish.a));
  }

  // Shaved or short hair on the face: the skin over its roots is duller, and each hair that shows is a dark fleck lying downward.
  float shaven = beardCover(stubbleUpper, stubbleLower, vPlace);
  float bearded = beardCover(beardUpper, beardLower, vPlace);
  if (max(shaven, bearded) > 0.003) {
    float hairy = max(shaven, bearded);
    float ragged = clamp(hairy + 0.4 * (clouds(mm * 0.3 + 13.0) - 0.5) * smoothstep(0.0, 0.3, hairy) * (1.0 - 0.7 * hairy), 0.0, 1.0) * (1.0 - lips) * (1.0 - scar.y);
    // Three growths of short hairs, each a dark fleck longer than it is wide, lying the way hair grows there.
    vec3 lying = mm + vec3(0.0, 0.0, 0.35 * mm.y);
    float flecks = 0.0;
    for (int growth = 0; growth < 3; growth++) {
      vec3 found = spots(lying * vec3(2.3, 1.05, 2.3) * (1.0 + 0.17 * float(growth)) + 19.0 * float(growth));
      flecks = max(flecks, smoothstep(0.42, 0.2, found.x) * step(found.z, ragged * 1.15) * (0.6 + 0.4 * fract(found.z * 13.0)));
    }
    vec3 dulled = colour * mix(vec3(0.66, 0.70, 0.76), clamp(beardColour / max(lightOf(beardColour), 0.02), 0.0, 1.6) * 0.62, 0.35);
    colour = mix(colour, dulled, 0.85 * ragged * (1.0 - 0.4 * tone));
    // Roots under the skin show through it, the more the denser they stand.
    colour = mix(colour, beardColour, 0.3 * ragged * ragged);
    colour = mix(colour, mix(beardColour, colour * 0.3, 0.3), flecks * (0.6 + 0.4 * ragged));
    // Under a beard there is hair behind hair, seen between the hairs in front as streaks that thin out at its edges.
    float behind = smoothstep(0.25, 1.05, bearded * ragged + 0.45 * (noise(lying * vec3(2.6, 0.5, 2.6)) - 0.5));
    colour = mix(colour, beardColour * mix(0.42, 0.7, lightOf(beardColour)), (0.85 - 0.5 * lightOf(beardColour)) * behind * smoothstep(0.02, 0.3, bearded));
  }

  // The lining of the mouth goes into the dark towards the throat.
  if (lining) colour *= mix(0.14, 0.78, smoothstep(0.75, 1.4, vPlace.z));

  // Make-up, in the order it is put on.
  if (blush.a > 0.0) {
    vec3 at = oneSide(vPlace);
    at.y -= 0.3 * (at.x - 0.42);
    float where = oval(at, vec3(0.44, 6.99, 1.15), vec3(0.27, 0.17, 0.7));
    colour = mix(colour, blush.rgb * (0.35 + 0.65 * lightOf(colour) / max(lightOf(blush.rgb), 0.05)), 0.62 * blush.a * where * where * (3.0 - 2.0 * where));
  }
  vec3 eye = eyeAt(vPlace);
  float facing = smoothstep(1.02, 1.14, vPlace.z) * smoothstep(7.0, 7.1, vPlace.y) * (1.0 - smoothstep(7.5, 7.6, vPlace.y));
  if (eyeshadow.a > 0.0) {
    float where = facing * smoothstep(-0.012, 0.004, eye.x) * (1.0 - smoothstep(0.035, 0.13 + 0.02 * eye.z, eye.x)) * (1.0 - smoothstep(0.95, 1.55, abs(eye.z - 0.12)));
    // A little along the lower lid's outer half too.
    where = max(where, 0.55 * facing * smoothstep(-0.01, 0.004, eye.y) * (1.0 - smoothstep(0.012, 0.045, eye.y)) * smoothstep(-0.2, 0.7, eye.z) * (1.0 - smoothstep(1.0, 1.3, eye.z)));
    vec3 shaded = eyeshadow.rgb * (0.4 + 0.6 * lightOf(colour) / max(lightOf(plain), 0.02));
    colour = mix(colour, shaded, 0.8 * eyeshadow.a * where);
  }
  if (eyeliner > 0.0) {
    float thick = mix(0.007, 0.02, eyeliner) * (0.45 + 0.55 * smoothstep(-1.0, 0.6, eye.z));
    float line = smoothstep(-0.03, -0.012, eye.x) * (1.0 - smoothstep(thick * 0.6, thick * 1.15, eye.x)) * smoothstep(-1.02, -0.75, eye.z) * (1.0 - smoothstep(0.98, 1.06, eye.z));
    // Its end sweeps up past the outer corner.
    float past = (eye.z - 0.95) * 0.137;
    float sweep = smoothstep(0.0, 0.006, past) * (1.0 - smoothstep(0.035 + 0.03 * eyeliner, 0.045 + 0.035 * eyeliner, past));
    float off = abs(vPlace.y - (7.292 + past * 0.62));
    line = max(line, sweep * (1.0 - smoothstep(0.3, 1.0, off / max(0.002, thick * 0.75 * (1.0 - past / 0.085)))));
    line = max(line, 0.55 * smoothstep(-0.02, -0.008, eye.y) * (1.0 - smoothstep(0.002, 0.007, eye.y)) * smoothstep(-0.7, 0.2, eye.z) * (1.0 - smoothstep(0.95, 1.05, eye.z)));
    colour = mix(colour, vec3(0.012, 0.010, 0.010), facing * line * min(1.0, 0.55 + eyeliner));
  }
  if (lipstick.a > 0.0) {
    // The lips' own light and dark stays under it.
    float shade = clamp(lightOf(colour) / max(lightOf(plain) * 0.62, 0.01), 0.45, 1.5);
    float edge = smoothstep(-0.001, 0.010, lipDepth(vPlace));
    colour = mix(colour, lipstick.rgb * mix(1.0, shade, 0.7), edge * lipstick.a * 0.92);
  }

  // Piercings: blood round a new one, pinker or darker skin round an old one, and the dark inside.
  Pierced pierced = piercedAt(vPlace, max(length(dFdx(mm)), length(dFdy(mm))));
  float sore = min(1.0, pierced.sore);
  colour *= mix(vec3(1.0), mix(vec3(1.02, 0.5, 0.47), vec3(1.02, 0.62, 0.58), tone), 0.9 * sore);
  colour *= mix(vec3(1.0), mix(vec3(0.95, 0.77, 0.76), vec3(0.7, 0.62, 0.62), tone), 0.75 * pierced.healed);
  colour = mix(colour, vec3(0.13, 0.022, 0.014), 0.75 * pierced.crust);
  // Shade in skin is red, not grey: what light gets there has gone through it.
  colour *= mix(vec3(1.0), pow(vec3(pierced.light), vec3(0.75, 1.15, 1.2)), 0.72);
  // Its walls are flesh.
  colour = mix(colour, colour * vec3(0.8, 0.42, 0.38) + vec3(0.012, 0.0, 0.0), pierced.inside);
  colour = mix(colour, vec3(0.016, 0.005, 0.004), 0.94 * pierced.dark);

  // Paint, blood and dirt lie over all of it, and wet skin is a little darker.
  vec4 coat = markedBy(markCoat);
  if (coat.a > 0.0) {
    vec3 laid = pow(coat.rgb / coat.a, vec3(2.0));
    float shade = clamp(lightOf(colour) / max(lightOf(plain), 1e-3), 0.5, 1.4);
    colour = mix(colour, laid * mix(1.0, shade, 0.35), min(1.0, coat.a * 1.02));
  }
  float grime = grimeAt(at, mm, limb);
  // Dirt keeps under the ends of nails.
  grime = max(grime, 0.8 * weather.z * nail.x * smoothstep(0.7, 0.9, nail.y));
  colour = mix(colour, vec3(0.062, 0.043, 0.028) * (0.7 + 0.6 * noise(mm * 0.3 + 70.0)), 0.9 * grime);
  colour *= 1.0 - 0.13 * max(flesh.a, sweatAt(at, limb));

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

/** How many hairs are grey, and what the others' colour is times. */
export const GREY_AMONG = /* glsl */ `uniform float grey;
uniform vec3 among;
vec3 greyOr(float chance) { return mix(vec3(1.0), among, step(grey, chance)); }
/** All of them taken together: what lies between hairs has to be of that, as it is seen with them from farther off. */
vec3 greyOnTheWhole() { return mix(among, vec3(1.0), grey); }
`;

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
${GREY_AMONG}/** What the stored light and shade averages. */
uniform float mean;
void main() {
  vec3 fine = texture(strands, vUv).rgb;
  float light = pow(toLinear(texture(shade, vUv).rgb).r / mean, 1.2);
  vec3 painted = colour * light * mix(0.5, 1.5, fine.r) * mix(0.84, 1.16, fine.g);
  // No head of hair is one colour: some locks are lighter and warmer.
  painted *= mix(vec3(0.93, 0.92, 0.93), vec3(1.1, 1.05, 1.0), fine.b);
  if (grey > 0.0) painted *= mix(among, vec3(1.0), smoothstep(-0.1, 0.1, 0.55 * fine.r + 0.45 * fine.g - mix(0.92, 0.08, grey)));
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
 * stray hairs. Every strand is drawn on its own: it starts and ends where it likes, and leans in toward the others.
 */
export const TUFTS_FRAGMENT = /* glsl */ `${HEAD}
in vec2 vUv;
uniform vec3 colour;
${GREY_AMONG}uniform float tufts;
/** 0 its colour, 1 which way it faces, 2 how much is there. */
uniform float kind;
out vec4 result;
${TOOLS}
vec4 ofStrand(float tuft, float strand) { return vec4(chance(vec3(tuft, strand, 7.0)), chance(vec3(strand, tuft, 13.0)).x); }
void main() {
  float at = vUv.x * tufts;
  float tuft = floor(at);
  float x = fract(at);
  float y = vUv.y;
  bool thin = tuft > 4.5;
  bool stray = tuft > 6.5;
  int strands = stray ? 5 : thin ? 15 : 44;
  float cover = 0.0;
  float light = 1.0;
  float lean = 0.0;
  vec3 hue = greyOnTheWhole();
  for (int strand = 0; strand < strands; strand += 1) {
    vec4 one = ofStrand(tuft, float(strand));
    vec4 two = ofStrand(tuft + 64.0, float(strand));
    // A lock is thickest in the middle, and its strands draw together toward its end.
    float from = 0.5 + (one.x - 0.5) * (0.72 + 0.2 * one.y);
    float gather = stray ? -0.15 : (0.35 + 0.4 * two.x) * smoothstep(0.25, 1.0, y);
    float middle = mix(from, 0.5 + 0.12 * (two.y - 0.5), gather);
    middle += (stray ? 0.05 : 0.018) * sin(y * (3.0 + 6.0 * two.z) + 6.283 * two.w) * smoothstep(0.0, 0.3, y);
    // It starts as a point: the ones at its sides start last.
    float starts = 0.17 * pow(2.0 * abs(from - 0.5), 1.4) + 0.12 * one.z * one.z;
    float ends = 1.0 - (stray ? 0.25 : 0.55) * one.w * one.w * one.w - 0.02;
    float width = (stray ? 0.011 : mix(0.011, 0.022, two.w)) * (1.0 - 0.65 * smoothstep(ends - 0.4, ends, y)) * mix(0.4, 1.0, smoothstep(starts, starts + 0.16, y));
    float away = (x - middle) / width;
    float there = (1.0 - smoothstep(0.65, 1.0, abs(away))) * smoothstep(starts, starts + 0.08, y) * (1.0 - smoothstep(ends - 0.06, ends, y));
    if (there <= 0.0) continue;
    light = mix(light, 0.5 + 1.0 * two.y * two.y, there);
    hue = mix(hue, greyOr(chance(vec3(strand, tuft, 91.0)).y), there);
    lean = mix(lean, clamp(away, -1.0, 1.0), there);
    cover = max(cover, there);
  }
  // No strand reaches the edges of its own tuft, or it would show in the next.
  cover *= smoothstep(0.0, 0.03, x) * smoothstep(0.0, 0.03, 1.0 - x);
  if (kind < 0.5) result = vec4(toSrgb(colour * hue * light * mix(0.8, 1.0, smoothstep(0.0, 0.3, y)) * mix(1.0, 1.12, smoothstep(0.6, 1.0, y))), 1.0);
  else if (kind < 1.5) result = vec4(normalize(vec3(lean * 0.75, 0.0, 1.0)) * 0.5 + 0.5, 1.0);
  else result = vec4(vec3(cover), 1.0);
}`;

/**
 * What beards are made of (beard.ts): tiles of a few separate hairs with gaps between, straight ones in the upper row and
 * coiled ones in the lower. The first tiles are the thickest; the last has only stray hairs.
 */
export const WHISKERS_FRAGMENT = /* glsl */ `${HEAD}
in vec2 vUv;
uniform vec3 colour;
${GREY_AMONG}uniform float tiles;
/** 0 its colour, 1 which way it faces, 2 how much is there. */
uniform float kind;
out vec4 result;
${TOOLS}
void main() {
  float at = vUv.x * tiles;
  float tile = floor(at);
  float x = fract(at);
  float y = fract(vUv.y * 2.0);
  bool coiled = vUv.y > 0.5;
  bool scattered = tile > tiles - 1.5;
  bool sparse = !scattered && tile > tiles - 2.5;
  int hairs = scattered ? 19 : sparse ? 6 : tile > 1.5 ? 12 : 17;
  float cover = 0.0;
  vec3 shade = greyOnTheWhole();
  float lean = 0.0;
  for (int hair = 0; hair < hairs; hair += 1) {
    vec4 one = vec4(chance(vec3(tile, hair, 31.0)), chance(vec3(hair, tile, 47.0)).x);
    vec4 two = vec4(chance(vec3(tile + 64.0, hair, 31.0)), chance(vec3(hair, tile + 64.0, 47.0)).x);
    // Side by side, each a little off its place, crossing here and there.
    float middle = 0.07 + 0.86 * (float(hair) + 0.5 + 0.9 * (one.x - 0.5)) / float(hairs);
    middle += (two.x - 0.5) * 0.17 * y + (two.y - 0.5) * 0.2 * y * y;
    float slant = 1.0;
    if (coiled) {
      float turns = 6.283 * (2.5 + 2.5 * two.z);
      float reach = (0.03 + 0.05 * one.y) * smoothstep(0.0, 0.15, y);
      middle += reach * sin(y * turns + 6.283 * one.y);
      slant = sqrt(1.0 + pow(reach * turns * cos(y * turns + 6.283 * one.y) * 0.5, 2.0));
    }
    float starts = (sparse ? 0.45 : 0.25) * one.z;
    float ends = 1.0 - 0.4 * one.w * one.w - 0.02;
    if (scattered) {
      // Short ones, anywhere down the tile.
      starts = 0.72 * fract(float(hair) * 0.618 + 0.3 * one.z);
      ends = starts + 0.16 + 0.12 * one.w;
      middle = 0.05 + 0.9 * one.x + (two.x - 0.5) * 0.5 * (y - starts);
    }
    // Fine at the tip.
    float width = mix(0.0115, 0.018, two.w) * (1.0 - 0.8 * smoothstep(scattered ? starts : ends - 0.6, ends, y));
    float away = (x - middle) / (width * slant);
    float there = (1.0 - smoothstep(0.55, 1.0, abs(away))) * smoothstep(starts, starts + 0.05, y) * (1.0 - smoothstep(ends - 0.05, ends, y));
    if (there <= 0.0) continue;
    // No two hairs of a beard are quite the same colour.
    float warm = 0.16 * (two.z - 0.35);
    shade = mix(shade, (0.62 + 0.75 * two.y) * vec3(1.0 + warm, 1.0, 1.0 - warm) * greyOr(chance(vec3(hair, tile, 91.0)).y), there);
    lean = mix(lean, clamp(away, -1.0, 1.0), there);
    cover = max(cover, there);
  }
  cover *= smoothstep(0.0, 0.02, x) * smoothstep(0.0, 0.02, 1.0 - x);
  // Hair on the face is a little duller than on the head.
  if (kind < 0.5) result = vec4(toSrgb(mix(colour, vec3(lightOf(colour)), 0.22) * shade), 1.0);
  else if (kind < 1.5) result = vec4(normalize(vec3(lean * 0.35, 0.0, 1.0)) * 0.5 + 0.5, 1.0);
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
/** Each iris's colours, the character's left one's and its right one's: round the pupil, then toward the rim. */
uniform vec3 innerColour;
uniform vec3 outerColour;
uniform vec3 innerRight;
uniform vec3 outerRight;
/** How much larger than people's the irises are, 1 as theirs. */
uniform float irisGrown;
uniform vec3 white;
uniform float veins;
/** 1 to draw only what shines of itself. */
uniform float glowing;
out vec4 result;
${TOOLS}${PUPIL_SHAPES}
void main() {
  bool left = distance(vUv, middles.xy) < distance(vUv, middles.zw);
  // Where on the eye it is, by the size of a person's iris, and where on this one's own.
  vec2 on = (vUv - (left ? middles.xy : middles.zw)) / irisSize;
  // The eyes lie a little turned in their picture, each the other way.
  float roll = left ? 0.127 : -0.127;
  on = vec2(cos(roll) * on.x - sin(roll) * on.y, sin(roll) * on.x + cos(roll) * on.y);
  vec2 at = on / irisGrown;
  float seed = left ? 0.0 : 40.0;
  float away = length(at);
  float turn = atan(at.y, at.x);
  // Going round as a point on a circle, so the pattern meets itself.
  vec2 around = vec2(cos(turn), sin(turn));

  // The white: warmer and veined toward the corners.
  float outward = smoothstep(1.0, 2.3, away * irisGrown);
  vec3 eyeWhite = white * mix(vec3(1.0), vec3(0.93, 0.70, 0.63), outward * 0.8);
  vec3 bend = vec3(at * 1.4, seed) + 0.5 * vec3(noise(vec3(at * 3.0, seed)), noise(vec3(at * 3.0, seed + 9.0)), 0.0);
  float vein = 1.0 - smoothstep(0.0, 0.07, abs(noise(bend * vec3(1.3, 3.4, 1.0)) - 0.5));
  vein = max(vein, 0.7 * (1.0 - smoothstep(0.0, 0.05, abs(noise(bend * vec3(2.6, 5.2, 1.0) + 13.0) - 0.5))));
  eyeWhite = mix(eyeWhite, vec3(0.55, 0.09, 0.07) * min(1.0, 0.25 + 1.4 * lightOf(white)), vein * veins * smoothstep(1.1, 2.1, away * irisGrown) * 0.7);
  eyeWhite *= 1.0 + 0.05 * (clouds(vec3(at * 2.0, seed)) - 0.5);

  // The iris: threads running out from the pupil, a paler ruffle round it and a dark rim.
  float threads = noise(vec3(around * 26.0, away * 1.6 + seed)) * 0.55 + noise(vec3(around * 52.0, away * 2.4 + seed)) * 0.45;
  float waves = noise(vec3(around * 7.0, away * 3.0 + seed));
  float ruffle = 0.17 + 0.07 * waves;
  float outside = outsidePupil(at);
  vec3 iris = mix(left ? innerColour : innerRight, left ? outerColour : outerRight, smoothstep(ruffle - 0.08, ruffle + 0.22, outside));
  iris *= 0.45 + 1.15 * pow(threads, 1.25);
  iris *= 1.0 + 0.6 * exp(-pow((outside - ruffle) / 0.05, 2.0)) * (0.4 + threads);
  // Holes in the weave show the dark behind it.
  vec3 holes = spots(vec3(around * 5.0, away * 5.0 + seed));
  iris *= 1.0 - 0.45 * smoothstep(0.3, 0.12, holes.x) * smoothstep(ruffle, ruffle + 0.1, outside);
  float open = smoothstep(-0.025, 0.035, outside + 0.02 * (threads - 0.5));
  if (glowing > 0.5) {
    // Light has no shade on it: all of the iris, brightest about the pupil, and deeper in colour, since what is bright looks paler than it is.
    float most = max(max(iris.r, max(iris.g, iris.b)), 1e-3);
    result = vec4(toSrgb(pow(iris / most, vec3(2.2)) * most * mix(1.5, 0.8, smoothstep(0.0, 0.8, outside)) * open * (1.0 - smoothstep(0.86, 1.02, away))), 1.0);
    return;
  }
  // Light comes in from above and gathers on the far, lower side.
  iris *= 0.72 + 0.62 * smoothstep(-0.7, 0.8, at.y);
  iris *= mix(1.0, 0.2, smoothstep(0.76, 0.99, away));
  iris *= open;

  float isWhite = smoothstep(0.93, 1.1, away);
  vec3 colour = mix(iris, eyeWhite, isWhite);
  // A soft dark line where the white begins.
  colour *= 1.0 - 0.28 * exp(-pow((away - 1.05) / 0.09, 2.0));
  // The upper lid shades the top of the eye, and both corners lie deep.
  colour *= mix(0.3, 1.0, smoothstep(-0.95, 0.15, on.y + 0.08 * abs(on.x)));
  colour *= mix(1.0, 0.72, smoothstep(0.55, 1.0, on.y));
  colour *= mix(1.0, 0.5, smoothstep(1.35, 2.3, length(on)));
  result = vec4(toSrgb(colour), 1.0);
}`;

/** The patterns cloth is printed with (CLOTH_PATTERNS), on a `ground` with a `second` colour, by where on the cloth a place is in decimetres. */
export const PRINTS = /* glsl */ `
/** Bands across a direction, one every so far and each as wide as its share of that. */
float bands(float at, float every, float share) {
  float turn = at / every;
  float soft = max(fwidth(turn), 1e-4);
  float away = abs(fract(turn) - 0.5);
  return clamp((share * 0.5 - away) / soft + 0.5, 0.0, 1.0);
}
float above(float value, float line) {
  float soft = max(fwidth(value), 0.004);
  return smoothstep(line - soft, line + soft, value);
}
vec3 printedOn(vec2 at) {
  if (pattern < 0.5) return ground;
  if (pattern < 1.5) return mix(ground, second, bands(at.y, 0.44, 0.5));
  if (pattern < 2.5) return mix(ground, second, 0.85 * bands(at.x, 0.17, 0.12));
  if (pattern < 3.5) return mix(ground, second, 0.5 * (bands(at.x, 0.26, 0.5) + bands(at.y, 0.26, 0.5)));
  if (pattern < 4.5) {
    // Threads running both ways, each showing half the time: broad bands, a dark pair beside them and a fine pale line between.
    vec3 warp = mix(ground, second, bands(at.x, 1.1, 0.36));
    vec3 weft = mix(ground, second, bands(at.y, 1.1, 0.36));
    vec3 deep = min(ground, second) * 0.3;
    warp = mix(warp, deep, 0.85 * bands(at.x + 0.31, 1.1, 0.07) + 0.85 * bands(at.x - 0.31, 1.1, 0.07));
    weft = mix(weft, deep, 0.85 * bands(at.y + 0.31, 1.1, 0.07) + 0.85 * bands(at.y - 0.31, 1.1, 0.07));
    vec3 pale = mix(max(ground, second), vec3(0.8), 0.6);
    warp = mix(warp, pale, 0.8 * bands(at.x + 0.55, 1.1, 0.03));
    weft = mix(weft, pale, 0.8 * bands(at.y + 0.55, 1.1, 0.03));
    return 0.5 * (warp + weft);
  }
  if (pattern < 5.5) {
    vec2 cell = at / 0.3;
    cell.x += 0.5 * mod(floor(cell.y), 2.0);
    float away = length(fract(cell) - 0.5);
    float soft = max(length(vec2(dFdx(at.x), dFdy(at.y))) / 0.3, 1e-3);
    return mix(ground, second, clamp((0.21 - away) / soft + 0.5, 0.0, 1.0));
  }
  vec3 there = vec3(at * vec2(1.0, 1.5), 3.0);
  vec3 cloth = mix(ground, mix(ground, second, 0.55) * 0.75, above(clouds(there * 1.1 + 11.0), 0.5));
  cloth = mix(cloth, second, above(clouds(there * 1.3 + 47.0), 0.57));
  return mix(cloth, min(ground, second) * 0.28, above(clouds(there * 1.5 + 83.0), 0.62));
}
`;

/**
 * A garment's picture, one part of it dyed and printed. The kit's picture gives the cloth its folds, wear and weave: how
 * light it is beside the part's own colour. vPlace says where on the cloth a place is, in decimetres across and along.
 */
export const CLOTH_FRAGMENT = /* glsl */ `${HEAD}
in vec2 vUv;
in vec3 vPlace;
uniform sampler2D picture;
/** 0 leaves the part as the kit has it. */
uniform float dyed;
/** The part's colour in the kit's picture, what it is dyed, and the pattern's other colour, all in linear light. */
uniform vec3 before;
uniform vec3 ground;
uniform vec3 second;
/** Which of CLOTH_PATTERNS. */
uniform float pattern;
/** How large it is printed. */
uniform float size;
uniform float printed;
uniform float keepsPale;
/** Where only a part inside an outline is drawn, its corners. */
uniform vec2 outline[16];
uniform float outlineCount;
out vec4 result;
${TOOLS}
bool outlined() {
  bool inside = false;
  int count = int(outlineCount);
  for (int at = 0, last = count - 1; at < count; last = at++) {
    vec2 a = outline[at];
    vec2 b = outline[last];
    if ((a.y > vUv.y) != (b.y > vUv.y) && vUv.x < (b.x - a.x) * (vUv.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
${PRINTS}
void main() {
  if (outlineCount > 0.5 && !outlined()) discard;
  vec3 stored = toLinear(texture(picture, vUv).rgb);
  vec3 cloth = printedOn(vPlace.xy / size);
  if (dyed < 0.5) {
    result = vec4(toSrgb(stored), 1.0);
    return;
  }
  float own = max(lightOf(before), 0.004);
  float fine = (lightOf(stored) + 0.004) / (own + 0.004);
  float broad = (lightOf(toLinear(textureLod(picture, vUv, 4.5).rgb)) + 0.004) / (own + 0.004);
  // A print shows as light and dark of its own: under a new colour only the broad light and shade is left of it.
  float shade = pow(clamp(mix(fine, mix(1.0, broad, 0.6), printed), 0.0, 2.4), 0.8);
  vec3 dye = cloth * shade;
  dye = mix(dye, stored, keepsPale * smoothstep(2.4, 4.0, fine));
  result = vec4(toSrgb(dye), 1.0);
}`;
