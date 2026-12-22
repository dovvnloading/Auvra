#!/usr/bin/env node
// Builds the character creator's kit (data/character) from public-domain (CC0) human body data:
//
//   --body    the add-on data folder `src/mpfb/data` of github.com/makehumancommunity/mpfb2,
//             commit 232321450cb8f1090efb30dd70465c6749dc94d6
//   --assets  the unpacked system asset pack
//             files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip
//             (SHA-256 b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107)
//
//   node scripts/character/buildKit.mjs --body <folder> --assets <folder>
//
// It writes data/character/body.kit (mesh, shapes, skeleton, weights, add-on fittings, previews) and
// the pictures in data/character/textures. Run it again only to change what the kit holds: the same
// inputs give the same bytes.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openness } from './bodyOcclusion.mjs';
import { HAIR_SHADE_MEAN, hairPictures, thinAtEdges } from './hairPictures.mjs';
import { coverage, decodePng, downscale, encodeJpeg, encodePng, fillUnused, paintOver, pickChannels } from './imageCodecs.mjs';
import { CLEAR_STEP, FIT_STEP, SHAPE_STEP, SectionWriter, UV_STEP, encodeColumns, encodeShape, wholeSteps, writeKit } from './kitFormat.mjs';
import { readFitting, readMaterial, readMesh, readShape } from './sourceFiles.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '../../data/character');
const textureDir = path.join(outDir, 'textures');

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, word, index, all) => (
  word.startsWith('--') ? [...pairs, [word.slice(2), all[index + 1]]] : pairs
), []));
if (!args.body || !args.assets) {
  console.error('Usage: node scripts/character/buildKit.mjs --body <add-on data folder> --assets <unpacked asset pack>');
  process.exit(1);
}
const bodyDir = path.resolve(args.body);
const assetDir = path.resolve(args.assets);

// ---- What the kit offers, with the names people see ----

// [source folder, the creator's own id, the name people see]
const HAIR = [
  ['short01', 'short-crop', 'Short crop'], ['short02', 'short-tousled', 'Short tousled'], ['short03', 'side-swept', 'Side swept'],
  ['short04', 'short-spiky', 'Short spiky'], ['afro01', 'short-afro', 'Short afro'], ['bob01', 'bob-fringe', 'Bob with fringe'],
  ['bob02', 'straight-bob', 'Straight bob'], ['long01', 'long-straight', 'Long straight'], ['ponytail01', 'ponytail', 'Ponytail'],
  ['braid01', 'long-braid', 'Long braid'],
];
// Logos printed on a shirt are covered with the same shirt's plain fabric from `from` texels away (one or a list);
// `across` says how wide the picture those are measured on is, if not as wide as the source's own;
// `previewLogo` is where the logo shows in the outfit's preview picture (256 pixels square), painted over too.
const CLOTHES = [
  { source: 'male_casualsuit01', id: 'denim-shirt-jeans', label: 'Denim shirt and jeans', slot: 'outfit', fits: 'male' },
  { source: 'male_casualsuit03', id: 'check-shirt-jeans', label: 'Check shirt and jeans', slot: 'outfit', fits: 'male' },
  { source: 'male_casualsuit05', id: 'jacket-jeans', label: 'Jacket and jeans', slot: 'outfit', fits: 'male' },
  {
    source: 'male_casualsuit06', id: 'white-tee-jeans', label: 'White T-shirt and jeans', slot: 'outfit', fits: 'male',
    logo: [{ x: 1092, y: 330, radius: 175, from: [0, 230] }, { x: 500, y: 285, radius: 95, from: [0, 150] }, { x: 1515, y: 345, radius: 40, from: [0, 90] }],
    previewLogo: { x: 148, y: 47.5, rx: 18, ry: 11 },
  },
  { source: 'male_casualsuit04', id: 'blue-tee-jeans', label: 'Blue T-shirt and jeans', slot: 'outfit', fits: 'male', logo: { x: 1128, y: 340, radius: 150, from: [0, 270] }, previewLogo: { x: 126.5, y: 55.5, rx: 19, ry: 18 } },
  { source: 'male_casualsuit02', id: 'long-sleeve-jeans', label: 'Long-sleeve top and jeans', slot: 'outfit', fits: 'male', logo: { x: 1140, y: 360, radius: 150, from: [0, 270] }, previewLogo: { x: 126.5, y: 55.5, rx: 19, ry: 18 } },
  { source: 'male_elegantsuit01', id: 'suit-tie', label: 'Suit and tie', slot: 'outfit', fits: 'male' },
  { source: 'male_worksuit01', id: 'overalls', label: 'Overalls', slot: 'outfit', fits: 'male' },
  { source: 'female_casualsuit01', id: 'fitted-tee-jeans', label: 'Fitted T-shirt and jeans', slot: 'outfit', fits: 'female', logo: { x: 1619, y: 475, radius: 180, from: [-330, 0] }, previewLogo: { x: 125.5, y: 57.5, rx: 19, ry: 19 } },
  { source: 'female_casualsuit02', id: 'loose-tee-shorts', label: 'Loose T-shirt and shorts', slot: 'outfit', fits: 'female', logo: { x: 1620, y: 460, radius: 180, from: [-330, 0] }, previewLogo: { x: 120, y: 74, rx: 34, ry: 32 } },
  { source: 'female_elegantsuit01', id: 'blouse-skirt', label: 'Blouse and skirt', slot: 'outfit', fits: 'female' },
  { source: 'female_sportsuit01', id: 'crop-top-leggings', label: 'Crop top and leggings', slot: 'outfit', fits: 'female' },
  { source: 'shoes01', id: 'brown-dress-shoes', label: 'Brown dress shoes', slot: 'shoes' },
  { source: 'shoes04', id: 'black-dress-shoes', label: 'Black dress shoes', slot: 'shoes' },
  { source: 'shoes03', id: 'black-boots', label: 'Black boots', slot: 'shoes' },
  { source: 'shoes05', id: 'white-trainers', label: 'White trainers', slot: 'shoes' },
  { source: 'shoes06', id: 'blue-trainers', label: 'Blue trainers', slot: 'shoes', logo: { x: 504, y: 829, radius: 36, from: [0, 30], across: 1024 } },
  { source: 'shoes02', id: 'camouflage-trainers', label: 'Camouflage trainers', slot: 'shoes' },
  { source: 'fedora01', id: 'fedora', label: 'Fedora', slot: 'hat' },
  { source: 'fedora_cocked', id: 'fedora-tipped', label: 'Fedora, tipped', slot: 'hat' },
];
// Two skin families, light and dark, each young and old, female and male; the creator blends the families.
const SKINS = [
  ['light-young-female', 'skins/young_caucasian_female'], ['light-young-male', 'skins/young_caucasian_male'],
  ['light-old-female', 'skins/old_caucasian_female'], ['light-old-male', 'skins/old_caucasian_male'],
  ['dark-young-female', 'skins/young_african_female'], ['dark-young-male', 'skins/young_african_male'],
  ['dark-old-female', 'skins/old_african_female'], ['dark-old-male', 'skins/old_african_male'],
];
const ITEMS = [
  { id: 'eyes', kind: 'eyes', dir: 'eyes/high-poly', label: 'Eyes' },
  { id: 'teeth', kind: 'teeth', dir: 'teeth/teeth_base', label: 'Teeth' },
  { id: 'tongue', kind: 'tongue', dir: 'tongue/tongue01', label: 'Tongue' },
  ...Array.from({ length: 12 }, (_, at) => ({ id: `brows-${at + 1}`, kind: 'eyebrows', dir: `eyebrows/eyebrow${String(at + 1).padStart(3, '0')}`, label: `Brows ${at + 1}` })),
  ...Array.from({ length: 4 }, (_, at) => ({ id: `lashes-${at + 1}`, kind: 'eyelashes', dir: `eyelashes/eyelashes0${at + 1}`, label: `Lashes ${at + 1}` })),
  ...HAIR.map(([source, id, label]) => ({ id: `hair-${id}`, kind: 'hair', dir: `hair/${source}`, label })),
  ...CLOTHES.map(({ source, id, ...entry }) => ({ ...entry, id: `clothes-${id}`, kind: 'clothes', dir: `clothes/${source}` })),
];

/** Shape folders left out: the kit has no parts for them. */
const LEFT_OUT_SHAPES = new Set(['genitals']);
const LEFT_OUT_GROUPS = new Set(['genitals', 'measure']);
/** Sliders for intimate detail, left out with their shapes. */
const LEFT_OUT_SLIDERS = new Set(['bulge-decr-incr', 'nipple-point-decr-incr', 'nipple-size-decr-incr']);

// ---- Base mesh and skeleton ----

const started = Date.now();
const base = readMesh(path.join(bodyDir, '3dobjs', 'base.obj'));
const sourceVertexCount = base.positions.length / 3;
const groupVertices = new Map();
for (const face of base.faces) {
  if (!groupVertices.has(face.group)) groupVertices.set(face.group, new Set());
  for (const vertex of face.vertices) groupVertices.get(face.group).add(vertex);
}
const bodyFaces = base.faces.filter((face) => face.group === 'body');
const bodyVertexCount = Math.max(...bodyFaces.flatMap((face) => face.vertices)) + 1;
if (groupVertices.get('body').size !== bodyVertexCount) throw new Error('The body vertices are not the first ones of the mesh');

const rig = JSON.parse(fs.readFileSync(path.join(bodyDir, 'rigs', 'standard', 'rig.mixamo.json'), 'utf8'));
const rigWeights = JSON.parse(fs.readFileSync(path.join(bodyDir, 'rigs', 'standard', 'weights.mixamo.json'), 'utf8')).weights;
const boneNames = [];
{
  const children = new Map();
  for (const [name, bone] of Object.entries(rig.bones)) {
    if (!children.has(bone.parent)) children.set(bone.parent, []);
    children.get(bone.parent).push(name);
  }
  const visit = (name) => {
    boneNames.push(name);
    for (const child of children.get(name) ?? []) visit(child);
  };
  for (const root of children.get('') ?? []) visit(root);
}
const endVertices = (end) => (end.strategy === 'CUBE' ? [...groupVertices.get(end.cube_name)].sort((a, b) => a - b) : [...end.vertex_indices]);

// ---- Add-ons ----

const itemSources = ITEMS.map((item) => {
  const dir = path.join(assetDir, item.dir);
  const fittingFile = fs.readdirSync(dir).find((name) => name.endsWith('.mhclo'));
  const fitting = readFitting(path.join(dir, fittingFile));
  const mesh = readMesh(path.join(dir, fitting.mesh));
  const material = fitting.material ? readMaterial(path.join(dir, fitting.material)) : {};
  if (fitting.anchors.length !== mesh.positions.length / 3) throw new Error(`${item.id}: ${fitting.anchors.length} fitted vertices for ${mesh.positions.length / 3} mesh vertices`);
  return { ...item, folder: dir, fitting, mesh, material };
});

// ---- The vertices the kit keeps: the body's, and every other one something reads ----

const needed = new Set(Array.from({ length: bodyVertexCount }, (_, vertex) => vertex));
for (const name of boneNames) {
  for (const vertex of endVertices(rig.bones[name].head)) needed.add(vertex);
  for (const vertex of endVertices(rig.bones[name].tail)) needed.add(vertex);
}
for (const item of itemSources) {
  for (const anchor of item.fitting.anchors) for (const vertex of anchor.vertices) needed.add(vertex);
  for (const scale of Object.values(item.fitting.scales)) {
    needed.add(scale.from);
    needed.add(scale.to);
  }
}
const kept = [...needed].sort((a, b) => a - b);
const keptIndex = new Int32Array(sourceVertexCount).fill(-1);
kept.forEach((vertex, index) => { keptIndex[vertex] = index; });
const keptOf = (vertex) => {
  const index = keptIndex[vertex];
  if (index < 0) throw new Error(`Vertex ${vertex} is not kept`);
  return index;
};
if (kept.length > 65535) throw new Error('Too many kit vertices for 16-bit indices');

const sections = new SectionWriter();
const basePositions = new Float32Array(kept.length * 3);
kept.forEach((vertex, index) => {
  for (let axis = 0; axis < 3; axis += 1) basePositions[index * 3 + axis] = base.positions[vertex * 3 + axis];
});

// ---- Shapes ----

const targetIndex = JSON.parse(fs.readFileSync(path.join(bodyDir, 'targets', 'target.json'), 'utf8'));
const leftOutShapeNames = new Set();
for (const { categories } of Object.values(targetIndex)) {
  for (const category of categories) if (LEFT_OUT_SLIDERS.has(category.name)) for (const name of category.targets) leftOutShapeNames.add(name);
}
const shapeFiles = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('_')) walk(path.join(dir, entry.name));
    } else if (entry.name.endsWith('.target.gz')) shapeFiles.push(path.join(dir, entry.name));
  }
};
walk(path.join(bodyDir, 'targets'));
const shapeKey = (file) => path.relative(path.join(bodyDir, 'targets'), file).replace(/\\/g, '/').replace(/\.target\.gz$/, '');
const shapes = new Map();
let roundingError = 0;
for (const file of shapeFiles.sort()) {
  const key = shapeKey(file);
  if (LEFT_OUT_SHAPES.has(key.split('/')[0]) || leftOutShapeNames.has(key.split('/').pop())) continue;
  const { indices, offsets } = readShape(file);
  const steps = new Int32Array(kept.length * 3);
  for (let at = 0; at < indices.length; at += 1) {
    const index = keptIndex[indices[at]];
    if (index < 0) continue;
    for (let axis = 0; axis < 3; axis += 1) {
      const exact = offsets[at * 3 + axis] / SHAPE_STEP;
      steps[index * 3 + axis] = Math.round(exact);
      roundingError = Math.max(roundingError, Math.abs(exact - Math.round(exact)));
    }
  }
  shapes.set(key, steps);
}

/** A shape stored as its difference from a close relative is far smaller; this names the relative. */
const relativeOf = (key) => {
  const name = key.split('/').pop();
  const folder = key.slice(0, key.length - name.length);
  const body = /^(female|male)-(baby|child|young|old)-(min|average|max)muscle-(min|average|max)weight-(.+)$/.exec(name);
  if (body && !(body[3] === 'average' && body[4] === 'average')) {
    const relative = `${folder}${body[1]}-${body[2]}-averagemuscle-averageweight-${body[5]}`;
    return shapes.has(relative) ? relative : null;
  }
  const ancestry = /^(african|asian)-(female|male)-(baby|child|young|old)$/.exec(name);
  if (ancestry) return `${folder}caucasian-${ancestry[2]}-${ancestry[3]}`;
  const unit = /^expression\/units\/(african|asian)\/(.+)$/.exec(key);
  if (unit) return `expression/units/caucasian/${unit[2]}`;
  return null;
};

const shapeKeys = [...shapes.keys()];
const shapeIndex = new Map(shapeKeys.map((key, index) => [key, index]));
const shapeEntries = [];
const shapeBytes = [];
let shapeLength = 0;
for (const key of shapeKeys) {
  const relative = relativeOf(key);
  if (relative && relativeOf(relative)) throw new Error(`${key}: its relative ${relative} has a relative of its own`);
  const own = shapes.get(key);
  let steps = own;
  if (relative) {
    const from = shapes.get(relative);
    steps = new Int32Array(own.length);
    for (let at = 0; at < own.length; at += 1) steps[at] = own[at] - from[at];
  }
  const { bytes } = encodeShape(steps);
  shapeEntries.push(relative ? { name: key, at: shapeLength, bytes: bytes.length, relative: shapeIndex.get(relative) } : { name: key, at: shapeLength, bytes: bytes.length });
  shapeBytes.push(bytes);
  shapeLength += bytes.length;
}
const shapeData = new Uint8Array(shapeLength);
{
  let at = 0;
  for (const bytes of shapeBytes) {
    shapeData.set(bytes, at);
    at += bytes.length;
  }
}

// ---- Sliders ----

const shapeByName = new Map();
for (const key of shapeKeys) {
  if (key.startsWith('macrodetails/') || key.startsWith('expression/') || (key.startsWith('breast/') && /cup|firmness/.test(key))) continue;
  const name = key.split('/').pop();
  if (shapeByName.has(name)) throw new Error(`Two shapes are called ${name}`);
  shapeByName.set(name, shapeIndex.get(key));
}
const shapeFor = (name) => {
  if (!name) return undefined;
  const index = shapeByName.get(name);
  if (index === undefined) throw new Error(`No shape called ${name}`);
  return index;
};
const sliders = [];
for (const [group, { categories }] of Object.entries(targetIndex)) {
  if (LEFT_OUT_GROUPS.has(group)) continue;
  for (const category of categories) {
    if (LEFT_OUT_SLIDERS.has(category.name)) continue;
    const ends = category.opposites ?? {};
    const slider = { id: category.name, group };
    if (category.has_left_and_right) {
      slider.left = { less: shapeFor(ends['negative-left']), more: shapeFor(ends['positive-left']) };
      slider.right = { less: shapeFor(ends['negative-right']), more: shapeFor(ends['positive-right']) };
    } else if (ends['negative-unsided'] || ends['positive-unsided']) {
      slider.less = shapeFor(ends['negative-unsided']);
      slider.more = shapeFor(ends['positive-unsided']);
    } else {
      // One-way: the category is its own and only shape.
      slider.more = shapeFor(category.targets[0]);
    }
    sliders.push(slider);
  }
}
const expressionNames = shapeKeys.filter((key) => key.startsWith('expression/units/caucasian/')).map((key) => key.split('/').pop());
const expressions = expressionNames.map((name) => ({
  id: name,
  african: shapeIndex.get(`expression/units/african/${name}`),
  asian: shapeIndex.get(`expression/units/asian/${name}`),
  caucasian: shapeIndex.get(`expression/units/caucasian/${name}`),
}));

// ---- Body surface ----

const position = (vertex) => [base.positions[vertex * 3], base.positions[vertex * 3 + 1], base.positions[vertex * 3 + 2]];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Splits polygons into triangles (a quad along its shorter diagonal) over corners shared by vertex and texture coordinate. */
const surfaceOf = (faces, uvs, toVertex, positionOf, flipV = true) => {
  const cornerIndex = new Map();
  const corners = [];
  const cornerUvs = [];
  const triangles = [];
  const corner = (vertex, uv) => {
    const key = `${vertex}/${uv}`;
    let index = cornerIndex.get(key);
    if (index === undefined) {
      index = corners.length;
      cornerIndex.set(key, index);
      corners.push(toVertex(vertex));
      const u = uv >= 0 ? uvs[uv * 2] : 0;
      const v = uv >= 0 ? uvs[uv * 2 + 1] : 0;
      cornerUvs.push(u, flipV ? 1 - v : v);
    }
    return index;
  };
  for (const face of faces) {
    const ids = face.vertices.map((vertex, at) => corner(vertex, face.uvs[at]));
    if (ids.length === 4) {
      const [a, b, c, d] = face.vertices.map(positionOf);
      if (distance(a, c) <= distance(b, d)) triangles.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
      else triangles.push(ids[0], ids[1], ids[3], ids[1], ids[2], ids[3]);
    } else {
      for (let at = 1; at + 1 < ids.length; at += 1) triangles.push(ids[0], ids[at], ids[at + 1]);
    }
  }
  return { corners, uvs: cornerUvs, triangles };
};

const indexArray = (values, top) => (top > 65535 ? Uint32Array.from(values) : Uint16Array.from(values));
const encodeUvs = (uvs, what) => {
  const u = [];
  const v = [];
  for (let at = 0; at < uvs.length; at += 2) {
    u.push(wholeSteps(uvs[at], UV_STEP, what));
    v.push(wholeSteps(uvs[at + 1], UV_STEP, what));
  }
  return encodeColumns([{ values: u, delta: true }, { values: v, delta: true }]);
};
const bodySurface = surfaceOf(bodyFaces, base.uvs, keptOf, position);
const bodySection = {
  corners: sections.add(Uint16Array.from(bodySurface.corners)),
  uvs: sections.add(encodeUvs(bodySurface.uvs, 'body texture position')),
  triangles: sections.add(indexArray(bodySurface.triangles, bodySurface.corners.length)),
  cornerCount: bodySurface.corners.length,
  triangleCount: bodySurface.triangles.length / 3,
  wideIndices: bodySurface.corners.length > 65535,
};

// ---- Skin weights: the four strongest bones per vertex ----

const boneIndex = new Map(boneNames.map((name, index) => [name, index]));
const influences = Array.from({ length: kept.length }, () => []);
for (const [name, pairs] of Object.entries(rigWeights)) {
  const bone = boneIndex.get(name);
  if (bone === undefined) throw new Error(`Weights for an unknown bone ${name}`);
  for (const [vertex, weight] of pairs) {
    const index = keptIndex[vertex];
    if (index >= 0 && weight > 0) influences[index].push([bone, weight]);
  }
}
const weightBones = new Uint8Array(kept.length * 4);
const weightValues = new Uint8Array(kept.length * 4);
let unweighted = 0;
influences.forEach((list, vertex) => {
  const strongest = list.sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4);
  const total = strongest.reduce((sum, [, weight]) => sum + weight, 0);
  if (!total) {
    unweighted += 1;
    weightBones[vertex * 4] = boneIndex.get('mixamorig:Hips');
    weightValues[vertex * 4] = 255;
    return;
  }
  const bytes = strongest.map(([, weight]) => Math.round((weight / total) * 255));
  bytes[0] += 255 - bytes.reduce((sum, value) => sum + value, 0);
  strongest.forEach(([bone], at) => {
    weightBones[vertex * 4 + at] = bone;
    weightValues[vertex * 4 + at] = bytes[at];
  });
});

// ---- Pictures ----

fs.mkdirSync(textureDir, { recursive: true });
const textures = {};
const writtenByContent = new Map();
const writeTexture = (name, bytes) => {
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  const same = writtenByContent.get(digest);
  if (same) return same;
  writtenByContent.set(digest, name);
  fs.writeFileSync(path.join(textureDir, name), bytes);
  textures[name] = bytes.length;
  return name;
};
const readPicture = (file) => decodePng(fs.readFileSync(file));
const uvTriangles = (surface) => {
  const out = new Float32Array(surface.triangles.length * 2);
  surface.triangles.forEach((corner, at) => {
    out[at * 2] = surface.uvs[corner * 2];
    out[at * 2 + 1] = 1 - surface.uvs[corner * 2 + 1];
  });
  return out;
};
const toLinear = (byte) => {
  const value = byte / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
const toSrgbByte = (value) => Math.round(255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055));
const opaque = (picture) => pickChannels(picture, [0, 1, 2]);

/**
 * The source's teeth are a mid grey, which reads as blue-grey under the stage's light. Lifts each
 * texel toward an ivory white by how grey it is: the teeth whiten, the red gums keep their colour.
 */
const whitenTeeth = (picture) => {
  const { data, channels } = picture;
  const gain = [1.42, 1.48, 1.38];
  for (let at = 0; at < data.length; at += channels) {
    const redness = data[at] - (data[at + 1] + data[at + 2]) / 2;
    const tooth = Math.min(1, Math.max(0, (30 - redness) / 20));
    if (!tooth) continue;
    for (let channel = 0; channel < 3; channel += 1) data[at + channel] = Math.min(255, Math.round(data[at + channel] * (1 + (gain[channel] - 1) * tooth)));
  }
  return picture;
};
const usedTexels = (picture) => {
  const used = new Uint8Array(picture.width * picture.height);
  for (let pixel = 0; pixel < used.length; pixel += 1) used[pixel] = picture.data[pixel * 4 + 3] > 8 ? 1 : 0;
  return used;
};
/** Covers a printed logo: texels in the circle far from the circle's usual colour take the texel `from` away. */
const coverLogo = (picture, { x, y, radius, from }) => {
  const { width, data } = picture;
  const inside = [];
  for (let py = y - radius; py <= y + radius; py += 1) {
    for (let px = x - radius; px <= x + radius; px += 1) if ((px - x) ** 2 + (py - y) ** 2 <= radius * radius) inside.push(py * width + px);
  }
  const median = [0, 1, 2].map((c) => {
    const values = inside.map((pixel) => data[pixel * 4 + c]).sort((a, b) => a - b);
    return values[values.length >> 1];
  });
  const mark = new Uint8Array(picture.width * picture.height);
  for (const pixel of inside) {
    const off = Math.abs(data[pixel * 4] - median[0]) + Math.abs(data[pixel * 4 + 1] - median[1]) + Math.abs(data[pixel * 4 + 2] - median[2]);
    if (off > 60) mark[pixel] = 1;
  }
  // Grow the marks past the logo's soft edge, then blend the patch in over a few texels.
  const grown = new Float32Array(mark.length);
  const reach = 6;
  for (const pixel of inside) {
    const px = pixel % width;
    const py = Math.floor(pixel / width);
    let nearest = Infinity;
    for (let dy = -reach; dy <= reach; dy += 1) {
      for (let dx = -reach; dx <= reach; dx += 1) {
        if (mark[(py + dy) * width + px + dx]) nearest = Math.min(nearest, Math.hypot(dx, dy));
      }
    }
    grown[pixel] = nearest <= reach - 3 ? 1 : nearest <= reach ? (reach - nearest) / 3 : 0;
  }
  const out = new Uint8Array(data);
  let covered = 0;
  for (const pixel of inside) {
    const blend = grown[pixel];
    if (!blend) continue;
    covered += 1;
    const source = pixel + from[1] * width + from[0];
    for (let c = 0; c < 4; c += 1) out[pixel * 4 + c] = Math.round(data[pixel * 4 + c] * (1 - blend) + data[source * 4 + c] * blend);
  }
  return { picture: { ...picture, data: out }, covered };
};
/** A 128-pixel preview on the panel's background colour. */
const PREVIEW_BACKGROUND = [38, 40, 46];
/** The colour every hair style's preview is shown in: the Brown swatch, which a woman starts with. */
const PREVIEW_HAIR_COLOUR = [0x4a, 0x31, 0x23];
/**
 * A preview picture as the creator shows it: half size, on the panel's colour, with any logo (`cover`, an ellipse) painted over.
 * A hair style's (`hairColour`) is shown in that colour, its own light evened out to it as its strands are, since the
 * colour is chosen apart from the style: the source pictures come in each style's own colour.
 */
const preview = (file, cover, hairColour = null) => {
  let source = decodePng(fs.readFileSync(file));
  if (cover) {
    const keep = new Uint8Array(source.width * source.height).fill(1);
    for (let y = 0; y < source.height; y += 1) {
      for (let x = 0; x < source.width; x += 1) {
        if (((x - cover.x) / cover.rx) ** 2 + ((y - cover.y) / cover.ry) ** 2 <= 1) keep[y * source.width + x] = 0;
      }
    }
    source = paintOver(source, keep);
  }
  const picture = downscale(source, 2);
  if (hairColour) {
    const light = new Float64Array(picture.width * picture.height);
    let sum = 0;
    let weight = 0;
    for (let pixel = 0; pixel < light.length; pixel += 1) {
      const at = pixel * 4;
      light[pixel] = 0.2126 * toLinear(picture.data[at]) + 0.7152 * toLinear(picture.data[at + 1]) + 0.0722 * toLinear(picture.data[at + 2]);
      sum += light[pixel] * picture.data[at + 3];
      weight += picture.data[at + 3];
    }
    const mean = Math.max(1e-6, sum / Math.max(1, weight));
    for (let pixel = 0; pixel < light.length; pixel += 1) {
      for (let c = 0; c < 3; c += 1) picture.data[pixel * 4 + c] = toSrgbByte(Math.min(1, (toLinear(hairColour[c]) * light[pixel]) / mean));
    }
  }
  const out = new Uint8Array(picture.width * picture.height * 3);
  for (let pixel = 0; pixel < picture.width * picture.height; pixel += 1) {
    const alpha = picture.data[pixel * 4 + 3] / 255;
    for (let c = 0; c < 3; c += 1) out[pixel * 3 + c] = Math.round(picture.data[pixel * 4 + c] * alpha + PREVIEW_BACKGROUND[c] * (1 - alpha));
  }
  return encodeJpeg({ width: picture.width, height: picture.height, channels: 3, data: out }, 85);
};

// Skins: the texels no part of the body uses are filled from the parts beside them.
const bodyUsed = coverage(2048, 2048, uvTriangles(bodySurface), 0);
const skins = {};
for (const [id, dir] of SKINS) {
  const material = readMaterial(path.join(assetDir, dir, `${path.basename(dir)}.mhmat`));
  const picture = readPicture(path.join(assetDir, dir, material.diffuseTexture[0]));
  if (picture.width !== 2048) throw new Error(`${dir}: expected a 2048-pixel skin`);
  skins[id] = writeTexture(`skin-${id}.jpg`, encodeJpeg(fillUnused(opaque(picture), bodyUsed), 86));
}

// ---- The body under close-fitting clothes ----

// Each clothing item's own list of body vertices it hides stops short in places (a shoulder under a sleeve),
// and where the cloth lies close the skin there shows through it in dots. So the body is also hidden where the
// item lies close over it, but never near the item's edges, where the skin meets a hem and must stay.

/**
 * Each body vertex's outward direction on the base body (faces weighted by their size), the vertices beside it, and
 * for each face round it the face's next and previous vertex: with it, a triangle wound as the face is.
 */
const bodyNormals = new Float64Array(bodyVertexCount * 3);
const bodyNeighbours = Array.from({ length: bodyVertexCount }, () => new Set());
const bodyCorners = Array.from({ length: bodyVertexCount }, () => []);
for (const face of bodyFaces) {
  const ids = face.vertices;
  // Newell's method: the polygon's normal, as long as twice its area.
  const normal = [0, 0, 0];
  ids.forEach((vertex, at) => {
    const [ax, ay, az] = position(vertex);
    const [bx, by, bz] = position(ids[(at + 1) % ids.length]);
    normal[0] += (ay - by) * (az + bz);
    normal[1] += (az - bz) * (ax + bx);
    normal[2] += (ax - bx) * (ay + by);
  });
  ids.forEach((vertex, at) => {
    for (let axis = 0; axis < 3; axis += 1) bodyNormals[vertex * 3 + axis] += normal[axis];
    bodyNeighbours[vertex].add(ids[(at + 1) % ids.length]);
    bodyNeighbours[vertex].add(ids[(at + ids.length - 1) % ids.length]);
    bodyCorners[vertex].push([ids[(at + 1) % ids.length], ids[(at + ids.length - 1) % ids.length]]);
  });
}
for (let vertex = 0; vertex < bodyVertexCount; vertex += 1) {
  const length = Math.hypot(bodyNormals[vertex * 3], bodyNormals[vertex * 3 + 1], bodyNormals[vertex * 3 + 2]) || 1;
  for (let axis = 0; axis < 3; axis += 1) bodyNormals[vertex * 3 + axis] /= length;
}
{
  // The body faces wind outward: the vertex farthest forward faces forward.
  let front = 0;
  for (let vertex = 1; vertex < bodyVertexCount; vertex += 1) if (base.positions[vertex * 3 + 2] > base.positions[front * 3 + 2]) front = vertex;
  if (bodyNormals[front * 3 + 2] <= 0) throw new Error('The body faces wind inward; the clothes would hide the wrong side');
}

// All in decimetres. The body is under an item where, along the skin's outward direction, the item's cloth lies
// between CLOSE_UNDER under the skin (cloth pushed into the body) and UNDER_OUT out from it; the edge of that area is
// the item's hems and openings. Away from them, the body is hidden where the cloth lies within CLOSE_OUT of the skin:
// there a broader or heavier body than the base one meets it. Looser cloth leaves the body be.
const CLOSE_UNDER = 0.1;
const UNDER_OUT = 0.4;
const CLOSE_OUT = 0.15;
/** How near the body place a piece of cloth hangs from must be, so a sleeve does not count as over the side it passes. */
const CLOSE_OWN_PLACE = 0.5;
/**
 * How many rings of body vertices in from the item's hems and openings the hiding starts: two, or one where the cloth
 * lies within SNUG_OUT of the skin, since no one sees in under a hem that close.
 */
const CLOSE_EDGE_RINGS = 2;
const SNUG_OUT = 0.05;

/** An item as the kit fits it on the base body, and the place on the body each of its vertices hangs from. */
const fitOnBase = (fitting) => {
  const p = base.positions;
  const scale = ['x', 'y', 'z'].map((axis, at) => {
    const measure = fitting.scales[axis];
    return measure && measure.length > 0 ? Math.abs(p[measure.from * 3 + at] - p[measure.to * 3 + at]) / measure.length : 1;
  });
  const cloth = new Float64Array(fitting.anchors.length * 3);
  const hangsFrom = new Float64Array(fitting.anchors.length * 3);
  fitting.anchors.forEach(({ vertices, weights, offset }, at) => {
    for (let axis = 0; axis < 3; axis += 1) {
      const place = weights[0] * p[vertices[0] * 3 + axis] + weights[1] * p[vertices[1] * 3 + axis] + weights[2] * p[vertices[2] * 3 + axis];
      hangsFrom[at * 3 + axis] = place;
      cloth[at * 3 + axis] = place + offset[axis] * scale[axis];
    }
  });
  return { cloth, hangsFrom };
};

/**
 * Where an item's cloth lies over the base body: for each body vertex its own list does not hide, the nearest of the
 * item's cloth triangles out along the skin's outward direction (from CLOSE_UNDER under the skin to UNDER_OUT out
 * from it), the weights of the place on it, and how far out from the skin that place lies.
 */
const clothOverBody = (fitting, faces, ownHidden) => {
  const p = base.positions;
  const { cloth, hangsFrom } = fitOnBase(fitting);
  const triangles = [];
  for (const face of faces) for (let at = 1; at + 1 < face.vertices.length; at += 1) triangles.push(face.vertices[0], face.vertices[at], face.vertices[at + 1]);
  // Triangles by the grid cells their bounds touch; a cell is wider than a ray is long, so one ray needs only the cells round its middle.
  const cell = CLOSE_UNDER + UNDER_OUT;
  const cellOf = (value) => Math.floor(value / cell);
  const grid = new Map();
  for (let triangle = 0; triangle < triangles.length / 3; triangle += 1) {
    const ids = triangles.slice(triangle * 3, triangle * 3 + 3);
    const low = [0, 1, 2].map((axis) => cellOf(Math.min(...ids.map((id) => cloth[id * 3 + axis]))));
    const high = [0, 1, 2].map((axis) => cellOf(Math.max(...ids.map((id) => cloth[id * 3 + axis]))));
    for (let x = low[0]; x <= high[0]; x += 1) {
      for (let y = low[1]; y <= high[1]; y += 1) {
        for (let z = low[2]; z <= high[2]; z += 1) {
          const key = `${x},${y},${z}`;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(triangle);
        }
      }
    }
  }
  // Where on the triangle the last ray met it: the weights of its second and third corners.
  let metU = 0;
  let metV = 0;
  /** How far along the ray (from `origin`, along unit `direction`) it meets the triangle, or Infinity (Möller–Trumbore). */
  const meets = (origin, direction, triangle) => {
    const [a, b, c] = [triangles[triangle * 3] * 3, triangles[triangle * 3 + 1] * 3, triangles[triangle * 3 + 2] * 3];
    const e1 = [cloth[b] - cloth[a], cloth[b + 1] - cloth[a + 1], cloth[b + 2] - cloth[a + 2]];
    const e2 = [cloth[c] - cloth[a], cloth[c + 1] - cloth[a + 1], cloth[c + 2] - cloth[a + 2]];
    const q = [direction[1] * e2[2] - direction[2] * e2[1], direction[2] * e2[0] - direction[0] * e2[2], direction[0] * e2[1] - direction[1] * e2[0]];
    const det = e1[0] * q[0] + e1[1] * q[1] + e1[2] * q[2];
    if (Math.abs(det) < 1e-12) return Infinity;
    const s = [origin[0] - cloth[a], origin[1] - cloth[a + 1], origin[2] - cloth[a + 2]];
    const u = (s[0] * q[0] + s[1] * q[1] + s[2] * q[2]) / det;
    if (u < 0 || u > 1) return Infinity;
    const r = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = (direction[0] * r[0] + direction[1] * r[1] + direction[2] * r[2]) / det;
    if (v < 0 || u + v > 1) return Infinity;
    const along = (e2[0] * r[0] + e2[1] * r[1] + e2[2] * r[2]) / det;
    metU = u;
    metV = v;
    return along >= 0 ? along : Infinity;
  };
  const hangsNear = (triangle, vertex) => [0, 1, 2].some((corner) => {
    const id = triangles[triangle * 3 + corner];
    return Math.hypot(hangsFrom[id * 3] - p[vertex * 3], hangsFrom[id * 3 + 1] - p[vertex * 3 + 1], hangsFrom[id * 3 + 2] - p[vertex * 3 + 2]) < CLOSE_OWN_PLACE;
  });
  const reach = CLOSE_UNDER + UNDER_OUT;
  const own = new Uint8Array(bodyVertexCount);
  for (const vertex of ownHidden) own[vertex] = 1;
  const over = new Array(bodyVertexCount).fill(null);
  for (let vertex = 0; vertex < bodyVertexCount; vertex += 1) {
    if (own[vertex]) continue;
    const direction = [bodyNormals[vertex * 3], bodyNormals[vertex * 3 + 1], bodyNormals[vertex * 3 + 2]];
    const origin = [0, 1, 2].map((axis) => p[vertex * 3 + axis] - direction[axis] * CLOSE_UNDER);
    const middle = [0, 1, 2].map((axis) => cellOf(origin[axis] + direction[axis] * (reach / 2)));
    const seen = new Set();
    let nearest = Infinity;
    let hit = null;
    for (let x = middle[0] - 1; x <= middle[0] + 1; x += 1) {
      for (let y = middle[1] - 1; y <= middle[1] + 1; y += 1) {
        for (let z = middle[2] - 1; z <= middle[2] + 1; z += 1) {
          for (const triangle of grid.get(`${x},${y},${z}`) ?? []) {
            if (seen.has(triangle)) continue;
            seen.add(triangle);
            const along = meets(origin, direction, triangle);
            if (along < nearest && along <= reach && hangsNear(triangle, vertex)) {
              nearest = along;
              hit = { triangle, weights: [1 - metU - metV, metU, metV] };
            }
          }
        }
      }
    }
    if (hit) over[vertex] = { ...hit, out: nearest - CLOSE_UNDER };
  }
  return { cloth, triangles, over };
};

/** Body vertices a clothing item lies close over (away from its hems) that its own list does not hide already. */
const closeCovered = ({ over }, ownHidden) => {
  let under = new Uint8Array(bodyVertexCount);
  /** How far out from the skin the item's own cloth lies at each body vertex under it (negative: pushed into the body). */
  const clothOut = new Float64Array(bodyVertexCount).fill(Infinity);
  for (const vertex of ownHidden) under[vertex] = 1;
  over.forEach((hit, vertex) => {
    if (!hit) return;
    under[vertex] = 1;
    clothOut[vertex] = hit.out;
  });
  // Away from the item's hems and openings: every vertex beside it under the item too, ring after ring.
  const awayFromEdges = [];
  for (let ring = 0; ring < CLOSE_EDGE_RINGS; ring += 1) {
    const inner = new Uint8Array(bodyVertexCount);
    for (let vertex = 0; vertex < bodyVertexCount; vertex += 1) {
      if (under[vertex] && [...bodyNeighbours[vertex]].every((beside) => under[beside])) inner[vertex] = 1;
    }
    under = inner;
    awayFromEdges.push(inner);
  }
  const own = new Set(ownHidden);
  const added = [];
  for (let vertex = 0; vertex < bodyVertexCount; vertex += 1) {
    if (own.has(vertex) || clothOut[vertex] > CLOSE_OUT) continue;
    const rings = clothOut[vertex] <= SNUG_OUT ? 1 : CLOSE_EDGE_RINGS;
    if (awayFromEdges[rings - 1][vertex]) added.push(vertex);
  }
  return added;
};

// ---- Cloth kept off the skin ----

// A heavier or more muscular build can swell the skin under some cloth more than it moves the body points the cloth
// hangs from, and the skin comes through: the back of the armpit through a short sleeve. Hiding that skin would open
// a gap at the hem it lies beside, so the kit pairs cloth and drawn skin instead, each pair with how far apart they lie
// on the base body: each cloth vertex with the skin triangle nearest it, and each skin vertex under the cloth with the
// cloth triangle over it. Once fitted on a shaped body, the cloth is pushed back out wherever the skin has come closer
// than its pair allows (fitItem): the first pairing keeps cloth points out of the skin, the second skin points under
// the cloth, which matters where the cloth is coarser than the skin.

/** Decimetres: cloth farther than this from the skin on the base body is left to hang as fitted. */
const CLEAR_REACH = 0.5;
/**
 * Decimetres: cloth lying farther out than this on the base body keeps only this much, plus an eighth of the rest
 * (so two layers stay in their order); cloth lying closer keeps what it has.
 */
const CLEAR_GAP = 0.03;
/** The least gap a pair keeps, from the gap it has on the base body. */
const keptGap = (gap) => (gap <= CLEAR_GAP ? gap : CLEAR_GAP + (gap - CLEAR_GAP) / 8);

/** The body's triangles, three kit vertices each, wound outward as its faces are. */
const bodyTriangles = [];
for (const face of bodyFaces) {
  for (let at = 1; at + 1 < face.vertices.length; at += 1) bodyTriangles.push(face.vertices[0], face.vertices[at], face.vertices[at + 1]);
}
const clearCellOf = (value) => Math.floor(value / CLEAR_REACH);
/** The body triangles by the grid cells their bounds touch; a cell is as wide as the reach, so the 27 round a point hold every triangle within it. */
const clearGrid = new Map();
for (let triangle = 0; triangle < bodyTriangles.length / 3; triangle += 1) {
  const ids = [bodyTriangles[triangle * 3], bodyTriangles[triangle * 3 + 1], bodyTriangles[triangle * 3 + 2]];
  const low = [0, 1, 2].map((axis) => clearCellOf(Math.min(...ids.map((id) => base.positions[id * 3 + axis]))));
  const high = [0, 1, 2].map((axis) => clearCellOf(Math.max(...ids.map((id) => base.positions[id * 3 + axis]))));
  for (let x = low[0]; x <= high[0]; x += 1) {
    for (let y = low[1]; y <= high[1]; y += 1) {
      for (let z = low[2]; z <= high[2]; z += 1) {
        const key = `${x},${y},${z}`;
        if (!clearGrid.has(key)) clearGrid.set(key, []);
        clearGrid.get(key).push(triangle);
      }
    }
  }
}

/** The weights on a body triangle's corners of its point nearest (px, py, pz), by which part of the triangle that point lies on. */
const nearestOnTriangle = (px, py, pz, triangle) => {
  const p = base.positions;
  const a = bodyTriangles[triangle * 3] * 3;
  const b = bodyTriangles[triangle * 3 + 1] * 3;
  const c = bodyTriangles[triangle * 3 + 2] * 3;
  const abx = p[b] - p[a]; const aby = p[b + 1] - p[a + 1]; const abz = p[b + 2] - p[a + 2];
  const acx = p[c] - p[a]; const acy = p[c + 1] - p[a + 1]; const acz = p[c + 2] - p[a + 2];
  const apx = px - p[a]; const apy = py - p[a + 1]; const apz = pz - p[a + 2];
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  const bpx = px - p[b]; const bpy = py - p[b + 1]; const bpz = pz - p[b + 2];
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const along = d1 / (d1 - d3);
    return [1 - along, along, 0];
  }
  const cpx = px - p[c]; const cpy = py - p[c + 1]; const cpz = pz - p[c + 2];
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const along = d2 / (d2 - d6);
    return [1 - along, 0, along];
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const along = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    return [0, 1 - along, along];
  }
  const share = 1 / (va + vb + vc);
  return [1 - (vb + vc) * share, vb * share, vc * share];
};

/**
 * For each of an item's vertices whose nearest skin on the base body is drawn and within reach: the vertex, that
 * skin's triangle, the weights of the nearest place on it, and the least gap the cloth keeps out from it.
 */
const keptClear = (fitting, vertices, hiddenBody) => {
  const p = base.positions;
  const { cloth } = fitOnBase(fitting);
  const hidden = new Uint8Array(bodyVertexCount);
  for (const vertex of hiddenBody) hidden[vertex] = 1;
  const checked = new Int32Array(bodyTriangles.length / 3).fill(-1);
  const entries = [];
  vertices.forEach((source, vertex) => {
    const [cx, cy, cz] = [cloth[source * 3], cloth[source * 3 + 1], cloth[source * 3 + 2]];
    const cell = [clearCellOf(cx), clearCellOf(cy), clearCellOf(cz)];
    let best = -1;
    let bestWeights = null;
    let bestDistance = CLEAR_REACH;
    for (let x = cell[0] - 1; x <= cell[0] + 1; x += 1) {
      for (let y = cell[1] - 1; y <= cell[1] + 1; y += 1) {
        for (let z = cell[2] - 1; z <= cell[2] + 1; z += 1) {
          for (const triangle of clearGrid.get(`${x},${y},${z}`) ?? []) {
            if (checked[triangle] === vertex) continue;
            checked[triangle] = vertex;
            const weights = nearestOnTriangle(cx, cy, cz, triangle);
            let distance = 0;
            for (let axis = 0; axis < 3; axis += 1) {
              const place = weights[0] * p[bodyTriangles[triangle * 3] * 3 + axis] + weights[1] * p[bodyTriangles[triangle * 3 + 1] * 3 + axis] + weights[2] * p[bodyTriangles[triangle * 3 + 2] * 3 + axis];
              distance += (cloth[source * 3 + axis] - place) ** 2;
            }
            distance = Math.sqrt(distance);
            if (distance < bestDistance) {
              best = triangle;
              bestWeights = weights;
              bestDistance = distance;
            }
          }
        }
      }
    }
    if (best < 0) return;
    const corners = [bodyTriangles[best * 3], bodyTriangles[best * 3 + 1], bodyTriangles[best * 3 + 2]];
    // Skin that is not drawn cannot show through.
    if (corners.some((corner) => hidden[corner])) return;
    const [a, b, c] = corners.map((corner) => [p[corner * 3], p[corner * 3 + 1], p[corner * 3 + 2]]);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const facing = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const length = Math.hypot(...facing);
    if (!(length > 0)) return;
    let gap = 0;
    for (let axis = 0; axis < 3; axis += 1) {
      const place = bestWeights[0] * a[axis] + bestWeights[1] * b[axis] + bestWeights[2] * c[axis];
      gap += (cloth[source * 3 + axis] - place) * facing[axis] / length;
    }
    entries.push({ vertex, corners: corners.map(keptOf), weights: bestWeights, gap: keptGap(gap) });
  });
  return entries;
};

/**
 * For each drawn skin vertex the item's cloth lies over (see clothOverBody): the vertex, the next and previous vertex
 * of the skin face round it that faces most nearly as the skin does there (with it, a triangle wound outward), the
 * cloth triangle over it, the weights of the place on that over the vertex, and the least gap that place keeps out
 * from the vertex along the skin's facing. The gap is measured along the skin, not the cloth: where cloth crosses the
 * skin at a slant (a cuff over a wrist), a push along the cloth's own facing would slide it along the arm instead.
 */
const skinUnderCloth = ({ cloth, triangles, over }, hiddenBody, renumbered) => {
  const p = base.positions;
  const hidden = new Uint8Array(bodyVertexCount);
  for (const vertex of hiddenBody) hidden[vertex] = 1;
  const at = (vertex) => [p[vertex * 3], p[vertex * 3 + 1], p[vertex * 3 + 2]];
  const entries = [];
  over.forEach((hit, vertex) => {
    if (!hit || hidden[vertex]) return;
    const here = at(vertex);
    let skin = null;
    let facing = null;
    let best = -Infinity;
    for (const [next, previous] of bodyCorners[vertex]) {
      const [a, b] = [at(next), at(previous)];
      const normal = [
        (a[1] - here[1]) * (b[2] - here[2]) - (a[2] - here[2]) * (b[1] - here[1]),
        (a[2] - here[2]) * (b[0] - here[0]) - (a[0] - here[0]) * (b[2] - here[2]),
        (a[0] - here[0]) * (b[1] - here[1]) - (a[1] - here[1]) * (b[0] - here[0]),
      ];
      const length = Math.hypot(...normal);
      if (!(length > 0)) continue;
      const along = (normal[0] * bodyNormals[vertex * 3] + normal[1] * bodyNormals[vertex * 3 + 1] + normal[2] * bodyNormals[vertex * 3 + 2]) / length;
      if (along > best) {
        best = along;
        skin = [next, previous];
        facing = normal.map((value) => value / length);
      }
    }
    if (!skin) return;
    const ids = [triangles[hit.triangle * 3], triangles[hit.triangle * 3 + 1], triangles[hit.triangle * 3 + 2]];
    let gap = 0;
    for (let axis = 0; axis < 3; axis += 1) {
      const place = hit.weights[0] * cloth[ids[0] * 3 + axis] + hit.weights[1] * cloth[ids[1] * 3 + axis] + hit.weights[2] * cloth[ids[2] * 3 + axis];
      gap += (place - here[axis]) * facing[axis];
    }
    entries.push({ vertex: keptOf(vertex), skin: skin.map(keptOf), corners: ids.map((id) => renumbered.get(id)), weights: hit.weights, gap: keptGap(gap) });
  });
  return entries;
};

/**
 * The columns of a set of pairs: the vertex, then (with `skin`) the two skin vertices that make its skin triangle,
 * the triangle's three corners (each of these as its change from the entry before), the three weights of the place on
 * the triangle, then the gap kept.
 */
const clearanceColumns = (entries, skin = false) => {
  const ids = skin ? 6 : 4;
  const columns = Array.from({ length: ids + 4 }, (_, at) => ({ values: [], delta: at < ids }));
  for (const entry of entries) {
    const values = [entry.vertex, ...(skin ? entry.skin : []), ...entry.corners, ...entry.weights.map((weight) => Math.round(weight / CLEAR_STEP)), Math.round(entry.gap / CLEAR_STEP)];
    values.forEach((value, column) => columns[column].values.push(value));
  }
  return encodeColumns(columns);
};

// ---- Add-on fittings ----

const items = [];
const report = [];
for (const item of itemSources) {
  const { fitting, mesh, material } = item;
  let faces = mesh.faces;
  if (item.kind === 'eyes') {
    // The see-through shell over each eye is left out; the eyeball's own surface is shiny instead.
    faces = faces.filter((face) => face.uvs.some((uv) => Math.hypot(mesh.uvs[uv * 2] - 0.933, mesh.uvs[uv * 2 + 1] - 0.067) > 0.09));
  }
  // Only the vertices some kept face uses, renumbered in their first order.
  const usedVertices = [...new Set(faces.flatMap((face) => face.vertices))].sort((a, b) => a - b);
  const renumbered = new Map(usedVertices.map((vertex, index) => [vertex, index]));
  const vertexCount = usedVertices.length;
  const surface = surfaceOf(faces, mesh.uvs, (vertex) => renumbered.get(vertex), (vertex) => [mesh.positions[vertex * 3], mesh.positions[vertex * 3 + 1], mesh.positions[vertex * 3 + 2]]);
  // Nine columns: the three body vertices (as changes from the add-on vertex before), the three
  // weights, then the offset along x, y and z.
  const columns = Array.from({ length: 9 }, (_, at) => ({ values: [], delta: at < 3 }));
  usedVertices.forEach((source) => {
    const anchor = fitting.anchors[source];
    for (let at = 0; at < 3; at += 1) {
      columns[at].values.push(keptOf(anchor.vertices[at]));
      columns[3 + at].values.push(wholeSteps(anchor.weights[at], FIT_STEP, `${item.id} fitting weight`));
      columns[6 + at].values.push(wholeSteps(anchor.offset[at], FIT_STEP, `${item.id} fitting offset`));
    }
  });
  const scales = {};
  for (const axis of ['x', 'y', 'z']) {
    const scale = fitting.scales[axis];
    scales[axis] = scale ? [keptOf(scale.from), keptOf(scale.to), scale.length] : null;
  }
  const ownHidden = fitting.hidden.filter((vertex) => vertex < bodyVertexCount);
  const clothOver = item.kind === 'clothes' ? clothOverBody(fitting, faces, ownHidden) : null;
  const closeOver = clothOver ? closeCovered(clothOver, ownHidden) : [];
  if (closeOver.length) report.push(`${item.id}: hides ${closeOver.length} more body vertices it lies close over`);
  const hiddenBody = [...ownHidden, ...closeOver].sort((a, b) => a - b);
  const hiddenRuns = [];
  for (const vertex of hiddenBody) {
    if (hiddenRuns.length && hiddenRuns[hiddenRuns.length - 1][1] === vertex - 1) hiddenRuns[hiddenRuns.length - 1][1] = vertex;
    else hiddenRuns.push([vertex, vertex]);
  }
  const offSkin = clothOver ? keptClear(fitting, usedVertices, hiddenBody) : [];
  const underCloth = clothOver ? skinUnderCloth(clothOver, hiddenBody, renumbered) : [];
  if (offSkin.length || underCloth.length) report.push(`${item.id}: keeps ${offSkin.length} cloth vertices off the skin and ${underCloth.length} skin vertices under the cloth`);
  const thumbFile = fs.readdirSync(item.folder).find((name) => name.endsWith('.thumb'));
  const entry = {
    id: item.id,
    kind: item.kind,
    label: item.label,
    ...(item.slot ? { slot: item.slot } : {}),
    ...(item.fits ? { fits: item.fits } : {}),
    depth: fitting.depth,
    vertexCount,
    anchors: sections.add(encodeColumns(columns)),
    scales,
    corners: sections.add(Uint16Array.from(surface.corners)),
    uvs: sections.add(encodeUvs(surface.uvs, `${item.id} texture position`)),
    triangles: sections.add(indexArray(surface.triangles, surface.corners.length)),
    cornerCount: surface.corners.length,
    triangleCount: surface.triangles.length / 3,
    wideIndices: surface.corners.length > 65535,
    ...(hiddenRuns.length ? { hidden: sections.add(Uint16Array.from(hiddenRuns.flat())) } : {}),
    ...(offSkin.length ? { offSkin: sections.add(clearanceColumns(offSkin)), offSkinCount: offSkin.length } : {}),
    ...(underCloth.length ? { underCloth: sections.add(clearanceColumns(underCloth, true)), underClothCount: underCloth.length } : {}),
    ...(thumbFile && item.kind !== 'eyes' ? { thumb: sections.add(preview(path.join(item.folder, thumbFile), item.previewLogo, item.kind === 'hair' ? PREVIEW_HAIR_COLOUR : null)) } : {}),
  };
  const texturePath = (key) => (material[key] ? path.join(item.folder, material[key][0]) : null);
  const diffuseFile = texturePath('diffuseTexture');
  if (item.kind === 'hair') {
    // Hair keeps only its strand detail: brightness evened out to the same average for every style,
    // so the one hair colour a character has looks the same on each, and the shine painted in taken out,
    // so highlights come from the light. A second picture says which way the strands run.
    const picture = downscale(readPicture(diffuseFile), 2);
    // Only texels on the hair's own surface are kept: the source pictures carry a web address in their spare corners.
    const onSurface = coverage(picture.width, picture.height, uvTriangles(surface), 2);
    const light = new Float64Array(picture.width * picture.height);
    let sum = 0;
    let weight = 0;
    let opaqueTexels = 0;
    for (let pixel = 0; pixel < light.length; pixel += 1) {
      const at = pixel * 4;
      light[pixel] = 0.2126 * toLinear(picture.data[at]) + 0.7152 * toLinear(picture.data[at + 1]) + 0.0722 * toLinear(picture.data[at + 2]);
      const alpha = onSurface[pixel] ? picture.data[at + 3] / 255 : 0;
      sum += light[pixel] * alpha;
      weight += alpha;
      if (picture.data[at + 3] >= 250) opaqueTexels += 1;
    }
    const gain = HAIR_SHADE_MEAN / Math.max(1e-6, sum / Math.max(1e-6, weight));
    const shade = { width: picture.width, height: picture.height, channels: 1, data: new Uint8Array(light.length) };
    let clipped = 0;
    for (let pixel = 0; pixel < light.length; pixel += 1) {
      const value = light[pixel] * gain;
      if (value > 1 && onSurface[pixel] && picture.data[pixel * 4 + 3] > 127) clipped += 1;
      shade.data[pixel] = toSrgbByte(Math.min(1, value));
    }
    const seeThrough = opaqueTexels < light.length;
    const shown = seeThrough ? usedTexels(picture).map((used, pixel) => used & onSurface[pixel]) : onSurface;
    const outline = pickChannels(picture, [3]);
    for (let pixel = 0; pixel < onSurface.length; pixel += 1) if (!onSurface[pixel]) outline.data[pixel] = 0;
    const made = hairPictures(fillUnused(shade, shown), outline);
    // Hair thins out where its mesh ends, but at seams, beyond the hair's own surface, its coverage carries on as it was, or a see-through line would show along each.
    const covering = fillUnused(thinAtEdges(outline, surface), coverage(picture.width, picture.height, uvTriangles(surface), 0));
    entry.material = {
      texture: writeTexture(`${item.id}.jpg`, encodeJpeg(made.shade, 88)),
      strands: writeTexture(`${item.id}-strands.jpg`, encodeJpeg(made.strands, 90)),
      ...(seeThrough ? { alpha: writeTexture(`${item.id}-alpha.png`, encodePng(covering)) } : {}),
      mode: seeThrough ? 'mask' : 'opaque',
      doubleSided: true,
    };
    report.push(`${item.id}: ${((clipped / Math.max(1, weight)) * 100).toFixed(2)}% of strand texels brighter than the stored range`);
  } else if (item.kind === 'eyebrows' || item.kind === 'eyelashes') {
    // Brows and lashes keep their coverage; their colour follows the character's hair.
    const picture = readPicture(diffuseFile);
    entry.material = {
      alpha: writeTexture(`${item.id}-alpha.png`, encodePng(pickChannels(picture, [3]))),
      mode: 'blend',
      doubleSided: true,
    };
  } else if (item.kind === 'eyes') {
    entry.material = { mode: 'opaque', roughness: 0.08 };
  } else if (item.kind === 'teeth' || item.kind === 'tongue') {
    // Unused texels filled, or the black around each small tooth darkens it in the smaller copies seen from a distance.
    const picture = readPicture(diffuseFile);
    const used = coverage(picture.width, picture.height, uvTriangles(surface), 0);
    const colour = downscale(fillUnused(item.kind === 'teeth' ? whitenTeeth(opaque(picture)) : opaque(picture), used), picture.width / 512);
    entry.material = { texture: writeTexture(`${item.id}.jpg`, encodeJpeg(colour, 86)), mode: 'opaque', roughness: item.kind === 'teeth' ? 0.35 : 0.45 };
  } else {
    // Clothes: printed logos are covered, the shading picture is multiplied in, unused texels filled.
    // Logos go first, on the plain colour: covered after the shading, a patch would bring the folds from
    // where it was copied, out of line with the folds around it.
    let picture = readPicture(diffuseFile);
    for (const logo of [item.logo ?? []].flat()) {
      const larger = logo.across ? picture.width / logo.across : 1;
      const { picture: cleaned, covered } = coverLogo(picture, {
        x: Math.round(logo.x * larger), y: Math.round(logo.y * larger), radius: Math.round(logo.radius * larger), from: logo.from.map((by) => Math.round(by * larger)),
      });
      picture = cleaned;
      report.push(`${item.id}: covered ${covered} logo texels`);
    }
    const occlusionFile = texturePath('aomapTexture');
    if (occlusionFile) {
      const occlusion = readPicture(occlusionFile);
      if (occlusion.width !== picture.width) throw new Error(`${item.id}: shading and colour pictures differ in size`);
      const data = new Uint8Array(picture.data);
      for (let pixel = 0; pixel < picture.width * picture.height; pixel += 1) {
        for (let c = 0; c < 3; c += 1) data[pixel * 4 + c] = Math.round((data[pixel * 4 + c] * occlusion.data[pixel * 4]) / 255);
      }
      picture = { ...picture, data };
    }
    const scale = picture.width / 1024;
    const used = coverage(picture.width, picture.height, uvTriangles(surface), 0);
    const colour = downscale(fillUnused(opaque(picture), used), scale);
    entry.material = { texture: writeTexture(`${item.id}.jpg`, encodeJpeg(colour, 85)), mode: 'opaque', doubleSided: !(material.backfaceCull?.[0] === 'True') };
    const normalFile = texturePath('normalmapTexture');
    if (normalFile) {
      const normal = readPicture(normalFile);
      const normalUsed = coverage(normal.width, normal.height, uvTriangles(surface), 0);
      entry.material.normal = writeTexture(`${item.id}-normal.jpg`, encodeJpeg(downscale(fillUnused(opaque(normal), normalUsed), normal.width / 1024), 90));
    }
  }
  items.push(entry);
}

// ---- The manifest ----

const manifest = {
  version: 1,
  shapeStep: SHAPE_STEP,
  fitStep: FIT_STEP,
  uvStep: UV_STEP,
  clearStep: CLEAR_STEP,
  hairShadeMean: HAIR_SHADE_MEAN,
  vertexCount: kept.length,
  bodyVertexCount,
  basePositions: sections.add(basePositions),
  body: bodySection,
  // How much open space each body vertex sees, for what lies within 16 cm.
  openness: sections.add(openness(basePositions, bodySurface.triangles.map((corner) => bodySurface.corners[corner]), bodyVertexCount, 1.6)),
  bones: boneNames.map((name) => {
    const bone = rig.bones[name];
    return {
      name,
      parent: bone.parent ? boneIndex.get(bone.parent) : -1,
      head: endVertices(bone.head).map(keptOf),
      tail: endVertices(bone.tail).map(keptOf),
    };
  }),
  weights: { bones: sections.add(weightBones), values: sections.add(weightValues) },
  shapes: shapeEntries,
  shapeData: sections.add(shapeData),
  sliders,
  expressions,
  skins,
  items,
  textures,
};
const kit = writeKit(manifest, sections);
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'body.kit'), kit);
// Pictures an earlier build wrote that this one did not.
for (const name of fs.readdirSync(textureDir)) {
  if (!(name in textures)) fs.rmSync(path.join(textureDir, name));
}

const megabytes = (bytes) => `${(bytes / 1e6).toFixed(2)} MB`;
const textureTotal = Object.values(textures).reduce((sum, bytes) => sum + bytes, 0);
console.log(`Kit vertices ${kept.length} (body ${bodyVertexCount}), body corners ${bodySection.cornerCount}, triangles ${bodySection.triangleCount}`);
console.log(`Bones ${boneNames.length}; vertices with no weight ${unweighted}`);
console.log(`Shapes ${shapeEntries.length} (${shapeEntries.filter((entry) => entry.relative !== undefined).length} stored against a relative), shape data ${megabytes(shapeLength)}, largest rounding ${(roundingError * SHAPE_STEP * 100).toFixed(4)} mm`);
console.log(`Sliders ${sliders.length}, expressions ${expressions.length}, add-ons ${items.length}`);
for (const line of report) console.log(line);
console.log(`body.kit ${megabytes(kit.length)}; ${Object.keys(textures).length} pictures ${megabytes(textureTotal)}; total ${megabytes(kit.length + textureTotal)}`);
console.log(`Done in ${((Date.now() - started) / 1000).toFixed(1)} s`);
