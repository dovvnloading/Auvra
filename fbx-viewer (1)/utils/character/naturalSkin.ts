/**
 * WHAT SKIN HAS OF ITS OWN
 *
 * Veins, sinews and hair on arms and legs, knuckles and elbows, sun, age spots, nails, sweat and grime: what the stored
 * pictures leave out, or show the same on everyone. For the skin's shaders (skinShaders.ts), in places on the body as
 * the kit has it before it is shaped (decimetres, Y up, facing +Z), the left side standing for both.
 */

/** The nails, thumb first: the middle of each, which way it faces and which way its tip is, and half its length and width. */
export const NAILS = [
  { middle: [3.919, 2.05, 2.848], out: [-0.453, 0.742, 0.494], tip: [-0.205, -0.626, 0.753], half: [0.076, 0.066] },
  { middle: [4.558, 1.658, 3.158], out: [0.727, 0.411, 0.549], tip: [-0.102, -0.727, 0.679], half: [0.073, 0.052] },
  { middle: [4.806, 1.39, 2.988], out: [0.839, 0.405, 0.363], tip: [0.104, -0.775, 0.623], half: [0.068, 0.054] },
  { middle: [4.939, 1.289, 2.7], out: [0.892, 0.319, 0.32], tip: [0.138, -0.867, 0.479], half: [0.068, 0.052] },
  { middle: [4.885, 1.339, 2.35], out: [0.946, 0.229, 0.229], tip: [0.128, -0.914, 0.386], half: [0.052, 0.042] },
] as const;

/** Where fingers begin and bend, index to little finger. */
const KNUCKLES = [[4.496, 2.03, 2.644], [4.608, 1.886, 2.479], [4.696, 1.825, 2.309], [4.745, 1.764, 2.124]] as const;
const FINGER_JOINTS = [[4.532, 1.895, 2.854], [4.712, 1.672, 2.691], [4.811, 1.617, 2.461], [4.807, 1.582, 2.221], [3.984, 2.11, 2.682]] as const;

const vec = (values: readonly number[]): string => `vec${values.length}(${values.map((value) => value.toFixed(4)).join(', ')})`;
const list = (type: string, name: string, values: readonly (readonly number[])[]): string => `const ${type} ${name}[${values.length}] = ${type}[${values.length}](${values.map(vec).join(', ')});`;

/** For the relief and the colour of skin, given the loop over a cell and those round it. They need TOOLS, \`mm\` in millimetres. */
export const naturalSkin = (eachNeighbour: string): string => /* glsl */ `
/** How far veins stand out, how much hair there is on arms and legs, how much on the chest and belly, and how far sinews show. */
uniform vec4 nature;
/** How much sun it has had, how much it sweats, how dirty it is, and how uneven its colour is. */
uniform vec4 weather;
/** How red or dark knuckles, elbows and knees are, and how many stretch marks there are. */
uniform vec2 worn;
/** Nail polish: its colour in linear light, and how much of it. */
uniform vec4 polish;

/** An arm or leg at a place: which way it runs, how far along it is (0 at its root, 1 at the elbow or knee, 2 at the wrist or ankle), and which way out of its middle the place is. */
struct Limb { vec3 way; float along; vec3 off; float arm; float leg; };
void alongBone(vec3 at, vec3 from, vec3 to, float first, inout float least, inout Limb limb) {
  vec3 way = to - from;
  float share = clamp(dot(at - from, way) / dot(way, way), 0.0, 1.0);
  vec3 off = at - from - way * share;
  float away = length(off);
  if (away >= least) return;
  least = away;
  limb.way = normalize(way);
  limb.along = first + share;
  limb.off = off - limb.way * dot(off, limb.way);
}
const vec3 WRIST = vec3(4.312, 2.452, 1.757);
const vec3 HIP = vec3(1.104, 0.486, 0.123);
const vec3 KNEE = vec3(1.581, -3.695, 0.32);
const vec3 ANKLE = vec3(2.196, -7.448, -0.009);
Limb limbAt(vec3 at) {
  Limb limb = Limb(vec3(0.0, -1.0, 0.0), 0.0, vec3(0.0), 0.0, 0.0);
  float least = 9.0;
  if (at.y > 0.9 && at.y < 6.0 && at.x > 1.45) {
    alongBone(at, vec3(1.677, 5.246, 0.146), vec3(3.129, 3.493, 0.132), 0.0, least, limb);
    alongBone(at, vec3(3.129, 3.493, 0.132), WRIST, 1.0, least, limb);
    alongBone(at, WRIST, vec3(4.608, 1.886, 2.479), 2.0, least, limb);
    alongBone(at, vec3(4.608, 1.886, 2.479), vec3(4.784, 1.303, 3.015), 3.0, least, limb);
    limb.arm = smoothstep(0.95, 0.75, least);
  } else if (at.y < 0.7) {
    alongBone(at, HIP, KNEE, 0.0, least, limb);
    alongBone(at, KNEE, ANKLE, 1.0, least, limb);
    limb.leg = smoothstep(0.7, 0.1, at.y);
  }
  return limb;
}
/** How far a place is on the back of the arm and hand: 1 on it, -1 on the inside. */
float backOfArm(Limb limb) {
  vec3 back = vec3(0.82, 0.56, 0.1);
  return dot(normalize(limb.off + 1e-5), normalize(back - limb.way * dot(back, limb.way)));
}

/** A line that wanders, forks and meets itself: 1 in its middle, \`wide\` mm from there to its edge. */
float wanderingLine(vec3 q, float cell, float wide) {
  vec3 at = q / cell;
  float step_ = 0.6 / cell;
  float here = noise(at);
  vec3 slope = vec3(noise(at + vec3(step_, 0.0, 0.0)), noise(at + vec3(0.0, step_, 0.0)), noise(at + vec3(0.0, 0.0, step_))) - here;
  float away = abs(here - 0.5) / max(length(slope) / 0.6, 0.18 / cell);
  return 1.0 - smoothstep(0.0, wide, away);
}

/** Veins: how far one stands out here, and how much of its colour shows. They run down the forearm and over the back of the hand; inside the wrist they only show. */
vec2 veinsAt(vec3 at, Limb limb) {
  float where = limb.arm * smoothstep(1.02, 1.3, limb.along) * smoothstep(3.25, 2.9, limb.along);
  if (nature.x <= 0.0 || where <= 0.0) return vec2(0.0);
  vec3 q = (at - WRIST) * 100.0;
  q -= limb.way * dot(q, limb.way) * 0.76;
  q += 5.0 * (vec3(noise(at * 5.0), noise(at * 5.0 + 20.0), noise(at * 5.0 + 40.0)) - 0.5);
  float back = backOfArm(limb);
  float hand = smoothstep(1.95, 2.15, limb.along);
  // Under more flesh here and less there, so they come and go.
  float shallow = smoothstep(0.3, 0.62, clouds(at * 1.7 + 6.0) + 0.28 * hand * back + 0.35 * (nature.x - 0.5));
  float large = wanderingLine(q, mix(17.0, 12.5, hand), mix(3.1, 2.7, hand));
  float small = wanderingLine(q + 60.0, 9.0, 1.5) * 0.5;
  float line = max(large, small * smoothstep(0.35, 0.8, nature.x)) * shallow * where;
  return vec2(line * mix(0.15, 1.0, smoothstep(-0.35, 0.25, back)), line * mix(1.0, 0.8, smoothstep(-0.2, 0.5, back))) * vec2(nature.x, sqrt(nature.x));
}

${list('vec3', 'KNUCKLES', KNUCKLES)}
${list('vec3', 'FINGER_JOINTS', FINGER_JOINTS)}

/** The sinews on the back of the hand, from the wrist to each knuckle: how far they stand out. */
float sinewsAt(vec3 at, Limb limb) {
  if (nature.w <= 0.0 || limb.arm <= 0.0 || limb.along < 1.9 || limb.along > 3.2) return 0.0;
  float back = smoothstep(0.1, 0.55, backOfArm(limb));
  vec3 out_ = normalize(vec3(0.82, 0.56, 0.1));
  float found = 0.0;
  for (int finger = 0; finger < 4; finger++) {
    vec3 from = WRIST + (KNUCKLES[finger] - KNUCKLES[1]) * 0.35;
    vec3 way = KNUCKLES[finger] - from;
    vec3 off = at - from;
    float along = dot(off, way) / dot(way, way);
    off -= way * along;
    off -= out_ * dot(off, out_);
    float wide = length(off) * 100.0 / mix(1.7, 2.8, clamp(along, 0.0, 1.0));
    found = max(found, exp(-wide * wide) * smoothstep(0.12, 0.45, along) * smoothstep(1.12, 0.9, along));
  }
  return found * back * nature.w;
}

/** Where skin is thicker and folds: knuckles, elbows and knees. */
float jointsAt(vec3 at, Limb limb) {
  if (limb.arm > 0.0 && limb.along > 1.8) {
    float found = 0.0;
    float back = smoothstep(-0.1, 0.5, backOfArm(limb));
    for (int finger = 0; finger < 4; finger++) found = max(found, 0.9 * oval(at, KNUCKLES[finger], vec3(0.23)));
    for (int finger = 0; finger < 5; finger++) found = max(found, oval(at, FINGER_JOINTS[finger], vec3(0.2)));
    return found * back;
  }
  return 0.9 * oval(at, vec3(3.2, 3.48, -0.28), vec3(0.55, 0.5, 0.5)) + 0.8 * oval(at, KNEE + vec3(0.0, 0.05, 0.55), vec3(0.55, 0.55, 0.6));
}

/** Where the sun gets to round a T-shirt and shorts. */
float sunnedAt(vec3 at, Limb limb) {
  float ragged = 0.03 * (clouds(at * 6.0) - 0.5);
  float arm = limb.arm * smoothstep(0.52, 0.58, limb.along + ragged);
  float neck = smoothstep(5.72, 5.8, at.y + ragged + 0.22 * smoothstep(0.2, 0.9, at.z) * smoothstep(0.7, 0.0, at.x));
  float leg = limb.leg * smoothstep(0.78, 0.83, limb.along + ragged) * smoothstep(2.02, 1.9, limb.along);
  float most = 0.75 + 0.35 * oval(at, vec3(0.2, 7.05, 1.4), vec3(0.6, 0.5, 0.9)) + 0.2 * arm * smoothstep(-0.2, 0.6, backOfArm(limb));
  return max(max(arm, neck), 0.8 * leg) * most;
}

/** How thickly hair grows on the body here, 0 to 1. */
float hairyAt(vec3 at, Limb limb) {
  float thick = 0.0;
  if (limb.arm > 0.0) {
    float back = backOfArm(limb);
    float fore = smoothstep(0.8, 1.25, limb.along) * smoothstep(2.12, 1.9, limb.along);
    float hand = smoothstep(1.95, 2.2, limb.along) * smoothstep(2.95, 2.6, limb.along) * smoothstep(0.25, 0.7, back) * smoothstep(2.6, 2.2, at.z);
    thick = nature.y * limb.arm * (max(fore * mix(0.12, 1.0, smoothstep(-0.45, 0.5, back)), 0.2 * smoothstep(0.35, 0.8, limb.along) * (1.0 - fore)) + 0.3 * hand);
  } else if (limb.leg > 0.0) {
    float shin = smoothstep(0.98, 1.2, limb.along) * smoothstep(2.0, 1.85, limb.along);
    thick = nature.y * limb.leg * max(shin, 0.5 * smoothstep(0.15, 0.6, limb.along) * (1.0 - shin) * (1.0 - 0.7 * jointsAt(at, limb)));
  }
  if (nature.z > 0.0 && at.y > 0.9 && at.y < 5.5 && at.x < 1.6 && at.z > 0.3) {
    float chest = oval(at, vec3(0.4, 4.6, 1.1), vec3(1.25, 0.95, 1.0));
    float belly = 0.8 * oval(at, vec3(0.0, 2.3, 1.1), vec3(0.75, 1.0, 0.9));
    float line = smoothstep(0.26, 0.06, at.x) * smoothstep(1.0, 1.4, at.y) * smoothstep(4.4, 3.8, at.y);
    thick = max(thick, nature.z * max(max(chest * 1.2, belly), 0.75 * line));
  }
  return clamp(thick, 0.0, 1.0) * mix(0.55, 1.15, clouds(at * 2.3 + 60.0));
}

/** Hair of the body: how much of one lies over this place. \`facing\` is the way the skin faces. */
float bodyHairAt(vec3 at, Limb limb, vec3 facing, float texel) {
  float thick = hairyAt(at, limb);
  if (thick <= 0.01) return 0.0;
  // Down along the limb and toward its outside; on the chest, to the middle and down.
  vec3 lie = limb.arm + limb.leg > 0.0 ? limb.way + 0.35 * vec3(0.3, -0.6, -0.6) * limb.arm : normalize(vec3(-0.7 * smoothstep(0.0, 0.3, at.x), -1.0, 0.0));
  // Each grows in a cell three times as long, the way they lie, as it is wide, so that a hair can be long and still keep to its cell and the next.
  vec3 axis = limb.arm + limb.leg > 0.0 ? limb.way : vec3(0.0, -1.0, 0.0);
  vec3 flat_ = at - axis * dot(at, axis) * (2.0 / 3.0);
  float bare = 1.0;
  for (int layer = 0; layer < 5; layer++) {
    float cell = 3.4 + 0.5 * float(layer);
    vec3 here = flat_ * 100.0 / cell + 17.0 * float(layer);
    vec3 first = floor(here);
    ${eachNeighbour}
      vec3 there = first + vec3(x, y, z);
      vec3 own = scattered(there);
      if (fract(own.x * 23.0 + own.y * 11.0) > thick) continue;
      vec3 off = here - there - own;
      off += axis * dot(off, axis) * 2.0;
      float deep = dot(off, facing);
      if (abs(deep) > 0.45) continue;
      off -= facing * deep;
      vec3 way = normalize(lie + 0.42 * (scattered(there + 9.0) - 0.5));
      way = normalize(way - facing * dot(way, facing));
      float long_ = mix(1.3, 2.75, own.z);
      float along = clamp(dot(off, way), 0.0, long_);
      float gone = along / long_;
      vec3 side = cross(facing, way);
      off -= way * along + side * (fract(own.z * 13.0) - 0.5) * 0.26 * gone * gone * long_;
      float wide = 0.06 * (1.0 - 0.6 * gone);
      float away = length(off) * cell;
      bare *= 1.0 - min(1.0, 3.0 * wide / max(texel, 2.0 * wide)) * (1.0 - smoothstep(wide, wide + texel * 0.8, away)) * (0.6 + 0.4 * own.y);
    }
  }
  return 1.0 - bare;
}

${list('vec3', 'NAIL_MIDDLE', NAILS.map(({ middle }) => middle))}
${list('vec3', 'NAIL_OUT', NAILS.map(({ out }) => out))}
${list('vec3', 'NAIL_TIP', NAILS.map(({ tip }) => tip))}
${list('vec2', 'NAIL_HALF', NAILS.map(({ half }) => half))}
/** Nails: how much of one is here, and how far toward its tip (-1 to 1). */
vec2 nailAt(vec3 at) {
  if (at.x < 3.7 || at.y > 2.4 || at.y < 1.1) return vec2(0.0);
  for (int finger = 0; finger < 5; finger++) {
    vec3 off = at - NAIL_MIDDLE[finger];
    if (length(off) > 0.13 || dot(off, NAIL_OUT[finger]) < -0.035) continue;
    vec2 on = vec2(dot(off, NAIL_TIP[finger]), dot(off, cross(NAIL_TIP[finger], NAIL_OUT[finger]))) / NAIL_HALF[finger];
    float edge = pow(pow(abs(on.x), 3.0) + pow(abs(on.y), 3.0), 1.0 / 3.0);
    if (edge < 1.1) return vec2(1.0 - smoothstep(0.9, 1.06, edge), on.x);
  }
  return vec2(0.0);
}

/** How wet with sweat a place is. */
float sweatAt(vec3 at, Limb limb) {
  if (weather.y <= 0.0) return 0.0;
  float most = 0.5 + 0.5 * oval(at, vec3(0.0, 7.75, 1.3), vec3(0.75, 0.5, 0.9)) + 0.4 * oval(at, vec3(0.0, 6.95, 1.55), vec3(0.35, 0.5, 0.5)) + 0.35 * oval(at, vec3(0.0, 5.8, 0.6), vec3(0.8, 0.6, 0.9)) + 0.2 * limb.arm;
  return clamp(weather.y * most * mix(0.75, 1.2, clouds(at * 1.6 + 80.0)), 0.0, 1.0);
}

/** How much dirt lies on a place: most on hands, elbows, knees and feet, and in patches elsewhere. */
float grimeAt(vec3 at, vec3 mm, Limb limb) {
  if (weather.z <= 0.0) return 0.0;
  float most = 0.42 + 0.45 * limb.arm * smoothstep(1.4, 2.2, limb.along) + 0.4 * limb.leg * smoothstep(1.6, 2.0, limb.along) + 0.3 * jointsAt(at, limb) + 0.2 * smoothstep(6.4, 5.7, at.y) * smoothstep(5.3, 5.7, at.y)
    + 0.22 * max(oval(at, vec3(0.5, 6.75, 1.25), vec3(0.45, 0.6, 0.6)), oval(at, vec3(0.2, 7.8, 1.45), vec3(0.8, 0.35, 0.6)));
  // A thin film all over, and smears of it: thick where it was wiped on, with edges, and caught in the skin's grain where thin.
  vec3 bent = mm + 11.0 * (vec3(noise(mm * 0.06), noise(mm * 0.06 + 20.0), noise(mm * 0.06 + 40.0)) - 0.5);
  float smear = 0.6 * clouds(bent * vec3(0.045, 0.08, 0.06) + 12.0) + 0.4 * clouds(bent * vec3(0.17, 0.4, 0.22) + 90.0);
  float line = 0.7 - 0.27 * weather.z * most;
  float fine = clouds(mm * 1.5 + 31.0);
  float thick = smoothstep(line - 0.07, line + 0.12, smear);
  thick *= mix(smoothstep(0.38, 0.62, fine), 1.0, thick);
  return clamp(weather.z * (0.4 * most * (0.5 + fine) + thick * (0.35 + 0.65 * most)), 0.0, 0.92);
}

/** Stretch marks: shallow stripes where skin grew fast, on the shoulders, hips and thighs. */
float stretchedAt(vec3 at, Limb limb) {
  if (worn.y <= 0.0) return 0.0;
  float where = oval(at, vec3(1.75, 4.75, 0.55), vec3(0.75, 0.6, 0.8)) + oval(at, vec3(1.5, 1.3, 0.2), vec3(0.6, 0.9, 1.0)) + limb.leg * smoothstep(0.75, 0.1, limb.along) * smoothstep(0.7, 1.5, at.x) + 0.8 * limb.arm * smoothstep(0.1, 0.3, limb.along) * smoothstep(0.75, 0.45, limb.along) * smoothstep(0.1, -0.5, backOfArm(limb));
  if (where <= 0.0) return 0.0;
  vec3 q = at * 100.0;
  q -= limb.way * dot(q, limb.way) * 0.93;
  float stripe = noise(q * 0.5 + 1.6 * noise(at * 5.0));
  float many = clamp(where, 0.0, 1.0) * worn.y;
  return smoothstep(0.82 - 0.2 * many, 0.93 - 0.16 * many, stripe) * smoothstep(0.0, 0.3, many);
}
`;
