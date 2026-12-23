import { HEAD, PRINTS, TOOLS } from '../skinShaders';

/**
 * The shaders tailored clothes are painted with, by where on the flat cloth a place is. First the cloth is laid: its
 * threads, seams, stitches and trims, onto three sheets. Its colour, relief and shine are then painted from those.
 * Sizes on cloth are decimetres and heights millimetres.
 */

/** The most pockets, buttons and the like on one garment, and the most ways its edges and seams are finished. */
export const MOST_TRIMS = 32;
export const MOST_FINISHES = 16;

export const TAILORED_VERTEX = /* glsl */ `${HEAD}
in vec2 uv;
in vec3 place;
/** How far the nearest edge is and how far along it, then the same of the nearest seam. */
in vec4 lines;
/** Where on the cloth it is, then how that edge and that seam are finished. */
in vec4 cloth;
in float piece;
uniform vec4 window;
uniform float rows;
uniform vec2 nudge;
out vec2 vUv;
out vec3 vPlace;
out vec4 vLines;
out vec2 vCloth;
flat out vec3 vKinds;
void main() {
  vec2 at = (uv - window.xy) / window.zw;
  gl_Position = vec4(at.x * 2.0 - 1.0 + nudge.x, rows * (at.y * 2.0 - 1.0) + nudge.y, 0.0, 1.0);
  vUv = uv;
  vPlace = place;
  vLines = lines;
  vCloth = cloth.xy;
  vKinds = vec3(cloth.zw, piece);
}`;

/** What a trim is, in the order the shader numbers them. */
export const TRIMS = ['patch', 'line', 'button', 'rivet', 'zip', 'opening', 'band', 'pocket', 'scoop', 'stitched'] as const;
export type TrimKind = (typeof TRIMS)[number];

const INPUTS = /* glsl */ `
in vec2 vUv;
in vec3 vPlace;
in vec4 vLines;
in vec2 vCloth;
flat in vec3 vKinds;
uniform float fabric;
/** How much of the cloth one texel is across. */
uniform float texel;
/** How worn it is, how dirty, how washed out, and how creased, 0 to 1. */
uniform vec4 used;
${TOOLS}
/** Everything about a place on the cloth: how high it stands, how light its threads are, how much of it shows undyed, how much is sewing thread; how deep in a hollow it is; what lies on the cloth there and how much of it, how shiny that is (1 smooth, 2 metal), and whether it is ribbed. */
struct Laid { float height; float light; float undyed; float thread; float hollow; vec4 other; float shine; float ribbed; };
`;

const LAYING = /* glsl */ `
uniform float grain;
uniform float relief;
/** For each finish: how wide its band is, whether that is ribbed, and how far in its two rows of stitches run (0 for none). */
uniform vec4 finishes[${MOST_FINISHES}];
/** And how deep the edge or seam lies, how thick the fold beside it is, how much it puckers, and nothing. */
uniform vec4 folds[${MOST_FINISHES}];
/** What each is closed with: what that is (1 a zip, 2 buttons), how far apart, how far off its line, and half how wide. */
uniform vec4 closings[${MOST_FINISHES}];
/** And from which height on the body to which, and its colour, with how much of it is metal. */
uniform vec2 heights[${MOST_FINISHES}];
uniform vec4 closingColours[${MOST_FINISHES}];
/** Each trim's middle and half its size on the cloth. */
uniform vec4 trims[${MOST_TRIMS}];
/** And how round its corners are, what it is (TRIMS), the piece it is on and how far it is turned. */
uniform vec4 trimForms[${MOST_TRIMS}];
/** And its own colour, with how much of it is metal. */
uniform vec4 trimColours[${MOST_TRIMS}];
uniform float trimCount;
/** How many pleats go round it from its waistband down. */
uniform float pleats;
/** A cloth's threads: how high (0 to 1), how light beside the rest (about 0), and how much of it shows undyed. */
vec3 threads(vec2 at) {
  float clear = smoothstep(1.8, 3.4, grain / texel);
  vec2 cell = at / grain;
  float slub = noise(vec3(at.x * 9.0, at.y * 1.3, 5.0)) - 0.5;
  float grainy = noise(vec3(at * 60.0, 2.0)) - 0.5;
  if (fabric < 0.5) {
    // Jersey: columns of small loops.
    float column = abs(fract(cell.x) - 0.5) * 2.0;
    float loops = 0.5 + 0.5 * sin((cell.y * 1.4 + column * 0.9) * 6.2832);
    return vec3(mix(0.5, (1.0 - column * column) * (0.65 + 0.35 * loops), clear), grainy * 0.8 + slub * 0.5, 0.0);
  }
  if (fabric < 1.5) {
    float ridge = 0.5 + 0.5 * cos(cell.x * 6.2832);
    float loops = 0.5 + 0.5 * sin(cell.y * 2.2 * 6.2832);
    return vec3(sqrt(ridge) * (0.85 + 0.15 * loops * clear), (ridge - 0.5) * 0.7 + grainy * 0.5, 0.0);
  }
  if (fabric < 2.5) {
    float nap = clouds(vec3(at * 30.0, 1.0));
    float fleck = noise(vec3(at * vec2(90.0, 45.0), 9.0));
    return vec3(mix(0.5, nap, 0.8), (nap - 0.5) * 0.9 + (fleck - 0.5) * 0.9, 0.0);
  }
  if (fabric < 3.5) {
    // Chunky knit: columns of stitches, each a V.
    float column = fract(cell.x) - 0.5;
    float leg = abs(column);
    float turn = fract(cell.y * 1.25 - leg * 1.5);
    float strand = 1.0 - pow(abs(turn - 0.5) * 2.0, 2.0);
    float round = 1.0 - pow(abs(leg - 0.25) * 4.0, 2.0);
    float ply = 0.5 + 0.5 * sin((turn * 2.0 + leg * 6.0) * 6.2832);
    return vec3(max(0.0, round) * (0.35 + 0.65 * strand) * (0.92 + 0.08 * ply), (round * strand - 0.5) * 0.7 + grainy * 0.5, 0.0);
  }
  if (fabric < 5.5) {
    // Plain weave: each thread over one and under the next; linen's are uneven.
    float uneven = fabric > 4.5 ? 1.0 : 0.0;
    vec2 there = cell + uneven * 0.35 * vec2(noise(vec3(at.yx * vec2(4.0, 40.0), 3.0)), noise(vec3(at * vec2(4.0, 40.0), 8.0)));
    vec2 wave = abs(fract(there) - 0.5) * 2.0;
    float over = mod(floor(there.x) + floor(there.y), 2.0);
    float height = over > 0.5 ? 1.0 - wave.x * wave.x : 1.0 - wave.y * wave.y;
    float warp = noise(vec3(floor(there.x) * 0.73, at.y * 2.0, 1.0)) - 0.5;
    float weft = noise(vec3(floor(there.y) * 0.73, at.x * 2.0, 6.0)) - 0.5;
    return vec3(mix(0.6, height, clear), mix(grainy * 0.5, over > 0.5 ? warp : weft, 0.35 + 0.65 * uneven) * 1.6 + slub * uneven, 0.0);
  }
  if (fabric < 7.5) {
    // Twill runs up slantwise; denim shows its white threads between the blue.
    float slant = cell.x * 0.72 + cell.y * 0.72;
    float line = 0.5 + 0.5 * sin(slant * 6.2832);
    float over = 0.5 + 0.5 * sin(cell.y * 1.9 * 6.2832 + floor(slant) * 2.4);
    // Yarn is uneven: streaks run up the cloth, some long and some short.
    float streak = noise(vec3(at.x * 46.0, at.y * 0.9, 12.0)) + 0.6 * noise(vec3(at.x * 90.0, at.y * 4.0, 31.0)) - 0.8;
    float denim = fabric < 6.5 ? 1.0 : 0.0;
    float white = denim * mix(0.34, smoothstep(0.35, 0.95, (1.0 - line) * 0.8 + 0.25 * over), clear) * (0.85 + 0.28 * streak);
    return vec3(mix(0.55, line * (0.8 + 0.2 * over), clear), streak * mix(0.25, 0.42, denim) + grainy * 0.35, white);
  }
  if (fabric < 8.5) {
    float across = abs(fract(cell.x) - 0.5) * 2.0;
    float ridge = sqrt(max(0.0, 1.0 - across * across));
    return vec3(ridge, (ridge - 0.6) * 0.8 + grainy * 0.9, 0.0);
  }
  if (fabric < 9.5) {
    float matted = clouds(vec3(at * vec2(26.0, 40.0), 3.0));
    float hairs = noise(vec3(at.x * 70.0 + 6.0 * noise(vec3(at * 12.0, 2.0)), at.y * 24.0, 7.0));
    return vec3(mix(matted, hairs, 0.4), (matted - 0.5) * 0.8 + (hairs - 0.5) * 0.9, 0.0);
  }
  if (fabric < 10.5) {
    // Tweed: a broken herringbone of flecked yarn.
    float way = mod(floor(at.x / (grain * 9.0)), 2.0) * 2.0 - 1.0;
    float slant = cell.y + way * cell.x;
    float line = 0.5 + 0.5 * sin(slant * 6.2832);
    vec2 there = at * vec2(38.0, 26.0) + 0.6 * noise(vec3(at * 15.0, 4.0));
    vec3 fleck = chance(vec3(floor(there), 3.0));
    vec2 from = (fract(there) - 0.3 - 0.4 * fleck.xz) * vec2(1.3, 1.0);
    float round = smoothstep(0.3, 0.16, length(from));
    float yarn = noise(vec3(at * vec2(30.0, 12.0), 8.0));
    return vec3(line, (line - 0.5) * 1.2 + (yarn - 0.5) * 1.3 + (fleck.x - 0.5) * round, step(0.9, fleck.y) * round * 0.8);
  }
  if (fabric < 11.5) {
    // Leather: grains with creases between them, finer and coarser by turns.
    vec3 scale = spots(vec3(at / grain * (0.8 + 0.4 * noise(vec3(at * 2.0, 1.0))), 0.5));
    float crease = smoothstep(0.0, 0.34, scale.y - scale.x);
    return vec3(crease * (0.8 + 0.2 * scale.z), (crease - 0.8) * 0.9 + slub * 0.4, 0.0);
  }
  if (fabric < 12.5) {
    float nap = clouds(vec3(at * vec2(20.0, 32.0), 6.0));
    float brushed = clouds(vec3(at * vec2(2.4, 1.4), 9.0));
    return vec3(nap, (nap - 0.5) * 0.9 + (brushed - 0.5) * 1.1, 0.0);
  }
  if (fabric < 13.5) return vec3(0.5 + 0.5 * sin(at.y / 0.006 * 6.2832) * clear, grainy * 0.4 + slub * 0.4, 0.0);
  if (fabric < 14.5) {
    float brushed = clouds(vec3(at * vec2(2.0, 1.2), 4.0));
    return vec3(clouds(vec3(at * 44.0, 2.0)), (brushed - 0.5) * 1.4 + grainy * 0.5, 0.0);
  }
  // Nylon: a fine grid that keeps tears from running.
  vec2 grid = abs(fract(cell) - 0.5) * 2.0;
  float bar = smoothstep(0.84, 0.97, max(grid.x, grid.y));
  return vec3(bar, bar * 0.6 + grainy * 0.3, 0.0);
}

float ribs(float along) {
  float ridge = 0.5 + 0.5 * cos(along / 0.034 * 6.2832);
  return sqrt(ridge);
}

/** A row of stitches so far from a line: how much of a thread is here, and how deep it has pulled the cloth. */
vec2 stitches(float off, float along, float every) {
  float near = abs(off);
  if (near > 0.06) return vec2(0.0);
  float turn = fract(along / every);
  float length = smoothstep(0.0, 0.12, turn) * smoothstep(0.8, 0.68, turn);
  float wide = 0.0055;
  float soft = max(texel * 0.6, 0.0015);
  return vec2(length * smoothstep(wide + soft, wide - soft, near), exp(-near * near / 0.0004) * (0.75 + 0.25 * length));
}

/** A button so far from its middle and so large. */
void button(inout Laid here, vec2 from, float reach, vec4 own) {
  float away = length(from) / reach;
  if (away > 2.5) return;
  float disc = smoothstep(1.06, 0.97, away);
  float bowl = smoothstep(0.78, 0.6, away);
  vec2 holes = abs(from) - reach * 0.2;
  float hole = own.w > 0.5 ? 0.0 : smoothstep(reach * 0.15, reach * 0.08, length(holes));
  here.height = mix(here.height - 0.8 * exp(-max(0.0, away - 1.0) * 7.0), 1.6 - 0.5 * bowl - 1.4 * hole, disc);
  here.hollow = mix(here.hollow + 0.7 * exp(-max(0.0, away - 1.0) * 9.0), 0.9 * hole + 0.2 * bowl, disc);
  here.other = mix(here.other, vec4(own.rgb, 1.0), disc);
  here.shine = mix(here.shine, own.w > 0.5 ? 2.0 : 1.0, disc);
  here.thread *= 1.0 - disc;
}
/** Half a zip along a line so far away: a row of teeth on a tape, the cloth stitched beside it. */
void zip(inout Laid here, float side, float along, float reach, vec4 own) {
  if (side > reach * 5.0) return;
  float tape = smoothstep(reach * 2.4, reach * 2.2, side);
  float tooth = step(0.35, fract(along / 0.026));
  float teeth = smoothstep(reach, reach * 0.75, side);
  here.height = mix(here.height + 0.5 * smoothstep(reach * 5.0, reach * 2.5, side), 0.1 + teeth * (0.5 + 0.8 * tooth), tape);
  here.hollow += 0.6 * tape * (1.0 - teeth * tooth);
  here.other = mix(here.other, vec4(mix(own.rgb * 0.35, own.rgb, teeth), 1.0), tape * (teeth > 0.5 ? 1.0 : 0.85));
  here.shine = mix(here.shine, own.w > 0.5 ? 2.0 : 1.0, teeth);
  vec2 sewn = stitches(side - reach * 3.2, along, 0.032);
  here.thread = max(here.thread, sewn.x);
  here.height += 0.2 * sewn.x - 0.3 * sewn.y;
}
void closing(inout Laid here, int which, float off, float along, float height) {
  vec4 how = closings[which];
  vec2 reach = heights[which];
  if (how.x < 0.5 || height > reach.x + how.w || height < reach.y - how.w) return;
  if (how.x < 1.5) zip(here, off, along, how.w, closingColours[which]);
  else {
    // How far one is from the next is counted down the body, on which cloth runs a little slantwise.
    float down = (reach.x - height) / how.y;
    float slope = length(vec2(dFdx(height), dFdy(height))) / texel;
    float from = (down - floor(down + 0.5)) * how.y / clamp(slope, 0.4, 1.3);
    button(here, vec2(off - how.z, from), how.w, closingColours[which]);
  }
}

Laid laidAt(vec2 at, vec3 body, vec4 lines) {
  Laid here;
  vec3 yarn = threads(at);
  here.height = yarn.x * relief;
  here.light = yarn.y;
  here.undyed = yarn.z;
  here.thread = 0.0;
  here.hollow = 0.0;
  here.other = vec4(0.0);
  here.shine = 0.0;
  here.ribbed = 0.0;
  if (pleats > 0.5) {
    // Each pleat rises to its fold, and drops away behind it to where the next one comes out from under it.
    float turn = fract(atan((body.z + 0.05) / 1.25, body.x / 1.75) / 6.28318 * pleats);
    float down = smoothstep(1.42, 1.34, body.y);
    float opens = down * (0.45 + 0.55 * smoothstep(1.3, -1.5, body.y));
    here.height += 7.0 * opens * turn * smoothstep(1.0, 0.95, turn);
    here.hollow += down * (0.75 * exp(-turn / 0.09) + 0.5 * smoothstep(0.965, 1.0, turn));
    here.light += 0.5 * down * exp(-pow((turn - 0.93) / 0.03, 2.0));
  }
  int rim = int(vKinds.x + 0.5);
  int seam = int(vKinds.y + 0.5);
  // Its edge: a band of ribbing, or cloth folded over and stitched down.
  vec4 finish = finishes[rim];
  vec4 fold = folds[rim];
  float in_ = lines.x;
  float inBand = finish.x > 0.0 ? smoothstep(finish.x + 0.006, finish.x - 0.006, in_) : 0.0;
  if (finish.y > 0.5) {
    float ridge = ribs(lines.y);
    here.height = mix(here.height, ridge * 0.75 + 0.35 * smoothstep(0.0, 0.05, in_), inBand);
    here.light = mix(here.light, (ridge - 0.6) * 0.9, inBand);
    here.undyed *= 1.0 - inBand;
    here.ribbed = inBand;
    float join_ = exp(-pow((in_ - finish.x) / 0.02, 2.0));
    here.height -= 0.9 * join_;
    here.hollow += 0.5 * join_;
  } else if (finish.x > 0.0) here.height += fold.y * inBand;
  here.height -= 0.8 * exp(-in_ / 0.012);
  float pucker = 0.0;
  for (int row = 0; row < 2; row++) {
    float far = row == 0 ? finish.z : finish.w;
    if (far <= 0.0) continue;
    vec2 sewn = stitches(in_ - far, lines.y + float(row) * 0.013, 0.032);
    here.thread = max(here.thread, sewn.x);
    here.height += 0.22 * sewn.x - 0.34 * sewn.y;
    here.hollow += 0.3 * sewn.y;
  }
  pucker += fold.z * exp(-in_ / 0.16) * smoothstep(0.0, 0.03, in_);
  // The nearest seam: a groove, and the stitches beside it.
  finish = finishes[seam];
  fold = folds[seam];
  float off = lines.z;
  float beside = finish.x > 0.0 ? smoothstep(finish.x + 0.006, finish.x - 0.006, off) : 0.0;
  here.height += fold.y * beside - fold.x * exp(-off / 0.011);
  here.hollow += 0.55 * min(1.0, fold.x) * exp(-off / 0.014);
  for (int row = 0; row < 2; row++) {
    float far = row == 0 ? finish.z : finish.w;
    if (far <= 0.0) continue;
    vec2 sewn = stitches(off - far, lines.w + float(row) * 0.013, 0.032);
    here.thread = max(here.thread, sewn.x);
    here.height += 0.22 * sewn.x - 0.34 * sewn.y;
    here.hollow += 0.3 * sewn.y;
  }
  closing(here, rim, lines.x, lines.y, body.y);
  closing(here, seam, lines.z, lines.w, body.y);
  float ripple = sin(lines.w * 19.0 + 4.0 * noise(vec3(lines.w * 3.0, 1.0, 2.0))) * exp(-off / 0.12) * fold.z;
  float hemRipple = sin(lines.y * 17.0 + 5.0 * noise(vec3(lines.y * 2.0, 7.0, 2.0))) * pucker;
  here.height += 0.45 * (ripple + hemRipple);
  // Pockets, buttons, zips and lines of stitching.
  for (int trim = 0; trim < int(trimCount); trim++) {
    vec4 form = trimForms[trim];
    if (abs(form.z - vKinds.z) > 0.5) continue;
    vec4 box = trims[trim];
    vec2 from = at - box.xy;
    float turn = form.w;
    from = vec2(cos(turn) * from.x + sin(turn) * from.y, -sin(turn) * from.x + cos(turn) * from.y);
    float what = form.y;
    if (what > 7.5 && what < 8.5) {
      // The mouth of a pocket cut out in a curve from a corner: the bag shows inside it.
      vec2 round_ = from / box.zw;
      float out_ = (length(round_) - 1.0) * min(box.z, box.w);
      if (out_ > 0.2) continue;
      float bag = smoothstep(0.004, -0.004, out_);
      here.height += -0.9 * bag + 0.7 * exp(-max(out_, 0.0) / 0.08) * (1.0 - bag);
      here.hollow += 0.75 * exp(min(out_, 0.0) / 0.035) * bag;
      float turned = atan(round_.y, round_.x) * 0.5 * (box.z + box.w);
      for (int row = 0; row < 2; row++) {
        vec2 sewn = stitches(out_ - (row == 0 ? 0.025 : 0.085), turned, 0.032) * (1.0 - bag);
        here.thread = max(here.thread * (1.0 - bag), sewn.x);
        here.height += 0.2 * sewn.x - 0.3 * sewn.y;
      }
      continue;
    }
    vec2 corner = abs(from) - box.zw + form.x;
    float inside = -(length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - form.x);
    // A back pocket comes to a point below.
    if (what > 6.5 && what < 7.5) inside = min(inside, dot(vec2(0.0, box.w) - vec2(abs(from.x), from.y), normalize(vec2(0.2, box.z))));
    if (inside < -0.12) continue;
    float edge = smoothstep(-0.004, 0.004, inside);
    // How far along its outline: near enough for stitches to be even.
    float along = abs(corner.x) < abs(corner.y) ? from.x : from.y;
    vec4 own = trimColours[trim];
    if (what < 0.5 || (what > 6.5 && what < 7.5)) {
      // A patch sewn on: thicker than the cloth, stitched round, open along its top; what is under it is hidden.
      here.height = mix(here.height, yarn.x * relief + 0.3, edge);
      here.hollow *= 1.0 - edge;
      here.thread *= 1.0 - edge;
      here.height += 0.9 * edge - 0.9 * exp(-abs(inside) / 0.01) * (1.0 - 0.5 * edge);
      here.hollow += 0.6 * exp(-abs(min(inside, 0.0)) / 0.02) * (1.0 - edge) + 0.25 * exp(-abs(inside) / 0.01);
      bool top = from.y < -box.w + 0.03;
      for (int row = 0; row < 2; row++) {
        float far = row == 0 ? 0.022 : own.w > 0.5 ? 0.075 : 0.0;
        if (far <= 0.0) continue;
        vec2 sewn = stitches(inside - far, along, 0.032) * edge;
        here.thread = max(here.thread, sewn.x);
        here.height += 0.2 * sewn.x - 0.3 * sewn.y;
      }
      if (top) here.hollow += 0.3 * exp(-abs(inside) / 0.014);
    } else if (what < 1.5) {
      float off_ = abs(from.y);
      if (abs(from.x) < box.z) {
        here.height -= 0.7 * exp(-off_ / 0.01) * box.w;
        here.hollow += 0.5 * exp(-off_ / 0.012) * box.w;
        for (int row = 0; row < 2; row++) {
          float far = row == 0 ? 0.018 : 0.07;
          vec2 sewn = stitches(from.y - far, from.x, 0.032);
          here.thread = max(here.thread, sewn.x);
          here.height += 0.2 * sewn.x - 0.3 * sewn.y;
        }
      }
    } else if (what < 2.5) {
      button(here, from, box.z, own);
    } else if (what < 3.5) {
      float away = length(from) / box.z;
      float disc = smoothstep(1.08, 0.95, away);
      here.height = mix(here.height, 1.2 - 0.9 * away * away, disc);
      here.hollow += 0.5 * exp(-abs(away - 1.1) * 8.0) * (1.0 - disc);
      here.other = mix(here.other, vec4(own.rgb, 1.0), disc);
      here.shine = mix(here.shine, 2.0, disc);
    } else if (what < 4.5) {
      // A zip: two rows of teeth on a tape, the cloth stitched either side.
      float side = abs(from.x);
      float tape = smoothstep(0.075, 0.068, side) * step(abs(from.y), box.w);
      float tooth = step(0.35, fract(from.y / 0.026 + (from.x > 0.0 ? 0.5 : 0.0)));
      float teeth = smoothstep(0.03, 0.022, side) * step(abs(from.y), box.w);
      here.height = mix(here.height, 0.1 + teeth * (0.5 + 0.8 * tooth), tape);
      here.hollow += 0.6 * tape * (1.0 - teeth * tooth);
      here.other = mix(here.other, vec4(mix(own.rgb * 0.5, own.rgb, teeth), 1.0), tape * (teeth > 0.5 ? 1.0 : 0.85));
      here.shine = mix(here.shine, own.w > 0.5 ? 2.0 : 1.0, teeth);
      vec2 sewn = stitches(side - 0.1, from.y, 0.032) * step(abs(from.y), box.w);
      here.thread = max(here.thread, sewn.x);
      here.height += 0.2 * sewn.x - 0.3 * sewn.y;
    } else if (what < 5.5) {
      // A slit in the cloth with a welt along it.
      float slit = smoothstep(0.014, 0.004, abs(from.y)) * smoothstep(0.0, 0.02, box.z - abs(from.x));
      float welt = smoothstep(box.w, box.w - 0.008, abs(from.y)) * smoothstep(0.0, 0.01, box.z - abs(from.x));
      here.height += 0.6 * welt - 1.4 * slit;
      here.hollow += 0.9 * slit;
      vec2 sewn = stitches(abs(from.y) - box.w - 0.012, from.x, 0.032) * step(abs(from.x), box.z);
      here.thread = max(here.thread, sewn.x);
    } else if (what > 8.5) {
      for (int row = 0; row < 2; row++) {
        vec2 sewn = stitches(inside - (row == 0 ? 0.0 : 0.06), along, 0.032);
        here.thread = max(here.thread, sewn.x);
        here.height += 0.2 * sewn.x - 0.3 * sewn.y;
        here.hollow += 0.25 * sewn.y;
      }
    } else {
      // A band laid on, stitched along both edges.
      here.height += 0.9 * edge - 0.6 * exp(-abs(inside) / 0.01) * (1.0 - edge);
      here.hollow += 0.45 * exp(-abs(inside) / 0.012) * (1.0 - edge);
      vec2 sewn = stitches(inside - 0.02, along, 0.032) * edge;
      here.thread = max(here.thread, sewn.x);
      here.height += 0.2 * sewn.x - 0.3 * sewn.y;
      if (own.w > 0.5) here.other = mix(here.other, vec4(own.rgb, 1.0), edge);
    }
  }
  // Creases that stay in cloth that has been worn.
  if (used.w > 0.0) {
    vec3 bent = body + 0.35 * vec3(noise(body * 1.7 + 3.0), noise(body * 1.7 + 17.0), noise(body * 1.7 + 29.0));
    float ridge = 1.0 - abs(noise(bent * vec3(2.0, 3.1, 2.0) + bent.yxz * 0.7) * 2.0 - 1.0);
    float finer = 1.0 - abs(noise(bent * vec3(5.0, 6.5, 5.0) + 11.0) * 2.0 - 1.0);
    float where = smoothstep(0.35, 0.75, clouds(body * 0.9 + 5.0));
    here.height += used.w * (1.7 * pow(ridge, 4.0) * where + 0.7 * pow(finer, 5.0) * (0.3 + 0.7 * where));
  }
  return here;
}
`;

/** Lays the cloth on its three sheets. */
export const TAILORED_LAYING_FRAGMENT = /* glsl */ `${HEAD}${INPUTS}${LAYING}
layout(location = 0) out vec4 threads_;
layout(location = 1) out vec4 other_;
layout(location = 2) out vec4 rest_;
void main() {
  Laid here = laidAt(vCloth, vPlace, vLines);
  threads_ = vec4(here.height, here.light, here.undyed, here.thread);
  other_ = here.other;
  rest_ = vec4(clamp(here.hollow, 0.0, 1.0), here.shine * 0.5, here.ribbed, 1.0);
}`;

const PAINTING = /* glsl */ `${INPUTS}
uniform sampler2D threads;
uniform sampler2D other;
uniform sampler2D rest;
Laid laid() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 one = texelFetch(threads, at, 0);
  vec4 three = texelFetch(rest, at, 0);
  return Laid(one.x, one.y, one.z, one.w, three.x, texelFetch(other, at, 0), three.y * 2.0, three.z);
}
/** Where cloth is rubbed as it is worn: 0 nowhere, 1 the most. Sides are one. */
float rubbed(vec3 body) {
  vec3 at = vec3(abs(body.x), body.yz);
  float knees = exp(-dot((at - vec3(1.55, -3.6, 0.95)) / vec3(0.55, 0.9, 0.6), (at - vec3(1.55, -3.6, 0.95)) / vec3(0.55, 0.9, 0.6)));
  float thighs = exp(-dot((at - vec3(1.2, -1.6, 1.1)) / vec3(0.5, 1.7, 0.6), (at - vec3(1.2, -1.6, 1.1)) / vec3(0.5, 1.7, 0.6)));
  float seat = exp(-dot((at - vec3(0.8, 0.1, -0.7)) / vec3(0.6, 0.7, 0.5), (at - vec3(0.8, 0.1, -0.7)) / vec3(0.6, 0.7, 0.5)));
  float elbows = exp(-dot((at - vec3(3.2, 3.5, -0.3)) / vec3(0.5, 0.6, 0.5), (at - vec3(3.2, 3.5, -0.3)) / vec3(0.5, 0.6, 0.5)));
  return min(1.0, knees + 0.8 * thighs + 0.8 * seat + elbows);
}
`;

export const TAILORED_COLOUR_FRAGMENT = /* glsl */ `${HEAD}${PAINTING}
uniform float mottled;
uniform vec3 ground;
uniform vec3 second;
uniform float pattern;
uniform float size;
uniform vec3 thread;
uniform vec3 dirt;
${PRINTS}
out vec4 result;
void main() {
  Laid here = laid();
  vec3 dye = printedOn(vCloth / size);
  // Threads catch and lose the light; the rest of the relief shades itself a little.
  dye *= 1.0 + mottled * here.light * 1.2;
  dye = mix(dye, mix(dye, vec3(0.62), 0.75), here.undyed * mottled * 1.6);
  // Where it has been washed and rubbed the dye goes first from what stands out.
  float rub = rubbed(vPlace) * (0.55 + 0.9 * (clouds(vPlace * vec3(1.6, 0.9, 1.6)) - 0.3));
  float broken = clouds(vec3(vCloth * 7.0, 4.0));
  float edges = exp(-vLines.x / 0.035) + 0.6 * exp(-vLines.z / 0.03);
  float raised = smoothstep(0.2, 1.4, here.height);
  float faded = used.z * (0.18 + 0.75 * rub + 0.2 * (broken - 0.5) + 0.35 * edges * raised);
  float worn = used.x * (0.75 * rub * smoothstep(0.3, 0.8, broken) + edges * smoothstep(0.25, 0.7, broken) * 0.9 + 0.15 * raised);
  // Washed-out cloth keeps the tint of its dye.
  vec3 pale = mix(vec3(0.6), dye / max(0.02, max(dye.r, max(dye.g, dye.b))) * 0.72, 0.5);
  pale = mix(dye, pale, 0.62);
  dye = mix(dye, pale, clamp(faded + 0.8 * worn, 0.0, 0.92));
  vec3 sewing = thread * (0.8 + 0.4 * noise(vec3(vCloth * 40.0, 3.0)));
  dye = mix(dye, sewing, here.thread * (1.0 - 0.4 * used.x));
  dye = mix(dye, here.other.rgb, here.other.a);
  dye *= 1.0 - 0.55 * clamp(here.hollow, 0.0, 1.0);
  // Dirt gathers low down, at the cuffs, knees and seat, and lies in the hollows.
  if (used.y > 0.0) {
    float low = smoothstep(-5.0, -8.0, vPlace.y) + 0.7 * rubbed(vPlace) + 0.8 * exp(-vLines.x / 0.3);
    float smear = clouds(vPlace * vec3(2.2, 1.4, 2.2) + 9.0);
    float splash = smoothstep(0.63, 0.7, clouds(vPlace * 6.0 + 21.0));
    float amount = used.y * clamp(0.25 + low, 0.0, 1.0) * smoothstep(0.62 - 0.45 * used.y, 0.95, smear + 0.25 * low);
    amount = max(amount, used.y * splash * smoothstep(0.2, 0.9, low + smear * 0.4) * 0.8);
    dye = mix(dye, dirt * (0.75 + 0.5 * broken), clamp(amount * (0.8 + 0.5 * here.hollow), 0.0, 0.9));
  }
  result = vec4(toSrgb(dye), 1.0);
}`;

export const TAILORED_NORMAL_FRAGMENT = /* glsl */ `${HEAD}
uniform sampler2D threads;
uniform float texel;
in vec2 vUv;
out vec4 result;
float heightAt(ivec2 at) { return texelFetch(threads, clamp(at, ivec2(0), textureSize(threads, 0) - 1), 0).r; }
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec2 slope = vec2(heightAt(at + ivec2(1, 0)) - heightAt(at - ivec2(1, 0)), heightAt(at + ivec2(0, 1)) - heightAt(at - ivec2(0, 1))) / (2.0 * texel * 100.0);
  // Steeper than this is the edge of something lying on the cloth, not a slope light runs down.
  slope *= 1.4 / max(1.4, length(slope));
  result = vec4(normalize(vec3(-slope, 1.0)) * 0.5 + 0.5, 1.0);
}`;

export const TAILORED_SURFACE_FRAGMENT = /* glsl */ `${HEAD}${PAINTING}
uniform float roughness;
out vec4 result;
void main() {
  Laid here = laid();
  float rough = roughness + 0.05 * here.light + 0.1 * used.y;
  rough = mix(rough, 0.92, here.ribbed);
  // Leather polishes where it is rubbed; cloth turns dull.
  rough += (fabric > 10.5 && fabric < 11.5 ? -0.12 : 0.06) * used.x * rubbed(vPlace);
  rough = mix(rough, 0.55, here.thread);
  rough = mix(rough, here.shine > 1.5 ? 0.34 : 0.4, here.other.a);
  float metal = here.shine > 1.5 ? here.other.a : 0.0;
  result = vec4(1.0 - 0.75 * clamp(here.hollow, 0.0, 1.0), clamp(rough, 0.05, 1.0), metal, 1.0);
}`;
