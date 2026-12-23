import type { CharacterKit, KitClearance, KitFollowers, KitItem, KitSkinClearance } from './kit';

/** What an add-on's offsets are scaled by on a body, per axis. */
export const offsetScales = ({ scales }: Pick<KitItem, 'scales'>, positions: Float32Array): number[] =>
  scales.map((scale, axis) => (scale && scale.length > 0 ? Math.abs(positions[scale.from * 3 + axis] - positions[scale.to * 3 + axis]) / scale.length : 1));

/**
 * Places an add-on's vertices over a shaped body: each is a weighted mix of three body vertices plus
 * an offset, and the offset grows and shrinks along each axis as the body does between two of its
 * vertices. `positions` are kit vertex places; the result has three numbers per add-on vertex.
 * The body is measured on `measureOn`, the body at rest: a face movement moves what an add-on hangs
 * from, never its size (an open jaw pulls apart the points the teeth are measured between).
 * Then cloth is pushed back out wherever the skin under it has come closer than it may (see KitClearance):
 * a build that swells the skin more than the points the cloth hangs from would show the skin through it.
 */
export const fitItem = (item: KitItem, positions: Float32Array, out: Float32Array = new Float32Array(item.vertexCount * 3), measureOn: Float32Array = positions): Float32Array => {
  const scale = offsetScales(item, measureOn);
  const { anchorVertices, anchorWeights, anchorOffsets } = item;
  for (let vertex = 0; vertex < item.vertexCount; vertex += 1) {
    const at = vertex * 3;
    const a = anchorVertices[at] * 3;
    const b = anchorVertices[at + 1] * 3;
    const c = anchorVertices[at + 2] * 3;
    const wa = anchorWeights[at];
    const wb = anchorWeights[at + 1];
    const wc = anchorWeights[at + 2];
    for (let axis = 0; axis < 3; axis += 1) {
      out[at + axis] = wa * positions[a + axis] + wb * positions[b + axis] + wc * positions[c + axis] + anchorOffsets[at + axis] * scale[axis];
    }
  }
  if (item.besideEars) keepBeside(item.besideEars, positions, out);
  if (item.offSkin) keepOffSkin(item.offSkin, positions, out);
  if (item.underCloth) keepUnderCloth(item.underCloth, positions, out);
  if (item.underHat) keepOffSkin(item.underHat.pairs, fitItem(item.underHat.hat, positions, undefined, measureOn), out);
  return out;
};

/** Moves each follower beside its point, by its share, but no nearer the head or farther from it. */
const keepBeside = ({ vertices, points, shares, gaps }: KitFollowers, positions: Float32Array, out: Float32Array): void => {
  vertices.forEach((vertex, entry) => {
    for (let axis = 1; axis < 3; axis += 1) {
      const beside = positions[points[entry] * 3 + axis] + gaps[entry * 2 + axis - 1];
      out[vertex * 3 + axis] += (beside - out[vertex * 3 + axis]) * shares[entry];
    }
  });
};

/** Pushes each paired add-on vertex out along its skin triangle's facing until it lies its least gap out from its place on that triangle. The triangle may be another add-on's as well, `positions` being that one's. */
const keepOffSkin = (pairs: KitClearance, positions: Float32Array, out: Float32Array): void => {
  const { vertices, corners, weights, gaps } = pairs;
  for (let entry = 0; entry < vertices.length; entry += 1) {
    const a = corners[entry * 3] * 3;
    const b = corners[entry * 3 + 1] * 3;
    const c = corners[entry * 3 + 2] * 3;
    const e1x = positions[b] - positions[a];
    const e1y = positions[b + 1] - positions[a + 1];
    const e1z = positions[b + 2] - positions[a + 2];
    const e2x = positions[c] - positions[a];
    const e2y = positions[c + 1] - positions[a + 1];
    const e2z = positions[c + 2] - positions[a + 2];
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const length = Math.hypot(nx, ny, nz);
    if (!(length > 0)) continue;
    nx /= length;
    ny /= length;
    nz /= length;
    const wa = weights[entry * 3];
    const wb = weights[entry * 3 + 1];
    const wc = weights[entry * 3 + 2];
    const at = vertices[entry] * 3;
    const gap = (out[at] - (wa * positions[a] + wb * positions[b] + wc * positions[c])) * nx
      + (out[at + 1] - (wa * positions[a + 1] + wb * positions[b + 1] + wc * positions[c + 1])) * ny
      + (out[at + 2] - (wa * positions[a + 2] + wb * positions[b + 2] + wc * positions[c + 2])) * nz;
    const push = gaps[entry] - gap;
    if (push > 0) {
      out[at] += push * nx;
      out[at + 1] += push * ny;
      out[at + 2] += push * nz;
    }
  }
};

/**
 * Pushes the add-on triangle over each paired skin vertex straight out from the skin, all three corners alike, until
 * its place over the vertex lies its least gap out from it. Where the cloth is coarser than the skin, a skin vertex
 * can come through between cloth vertices that each keep clear of the skin nearest them.
 */
const keepUnderCloth = (pairs: KitSkinClearance, positions: Float32Array, out: Float32Array): void => {
  const { vertices, skin: skinCorners, corners, weights, gaps } = pairs;
  for (let entry = 0; entry < vertices.length; entry += 1) {
    const skin = vertices[entry] * 3;
    const next = skinCorners[entry * 2] * 3;
    const previous = skinCorners[entry * 2 + 1] * 3;
    const e1x = positions[next] - positions[skin];
    const e1y = positions[next + 1] - positions[skin + 1];
    const e1z = positions[next + 2] - positions[skin + 2];
    const e2x = positions[previous] - positions[skin];
    const e2y = positions[previous + 1] - positions[skin + 1];
    const e2z = positions[previous + 2] - positions[skin + 2];
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const length = Math.hypot(nx, ny, nz);
    if (!(length > 0)) continue;
    nx /= length;
    ny /= length;
    nz /= length;
    const a = corners[entry * 3] * 3;
    const b = corners[entry * 3 + 1] * 3;
    const c = corners[entry * 3 + 2] * 3;
    const wa = weights[entry * 3];
    const wb = weights[entry * 3 + 1];
    const wc = weights[entry * 3 + 2];
    const gap = (wa * out[a] + wb * out[b] + wc * out[c] - positions[skin]) * nx
      + (wa * out[a + 1] + wb * out[b + 1] + wc * out[c + 1] - positions[skin + 1]) * ny
      + (wa * out[a + 2] + wb * out[b + 2] + wc * out[c + 2] - positions[skin + 2]) * nz;
    const push = gaps[entry] - gap;
    if (push > 0) {
      for (const corner of [a, b, c]) {
        out[corner] += push * nx;
        out[corner + 1] += push * ny;
        out[corner + 2] += push * nz;
      }
    }
  }
};

/** Whether each body vertex is covered by one of `items` (so the body there is not drawn). */
export const coveredBodyVertices = (kit: CharacterKit, items: readonly KitItem[]): Uint8Array => {
  const covered = new Uint8Array(kit.bodyVertexCount);
  for (const item of items) {
    const runs = item.hiddenRuns;
    if (!runs) continue;
    for (let at = 0; at + 1 < runs.length; at += 2) covered.fill(1, runs[at], runs[at + 1] + 1);
  }
  return covered;
};

/**
 * How strongly each bone moves each add-on vertex: its three body vertices' bones, mixed by their
 * weights, the four strongest kept. Returns bone numbers (kit bones) and weights summing to 1.
 */
export const itemSkinWeights = (kit: CharacterKit, item: KitItem): { bones: Uint8Array; weights: Float32Array } => {
  const bones = new Uint8Array(item.vertexCount * 4);
  const weights = new Float32Array(item.vertexCount * 4);
  const sums = new Float32Array(kit.bones.length);
  const touched: number[] = [];
  for (let vertex = 0; vertex < item.vertexCount; vertex += 1) {
    for (let anchor = 0; anchor < 3; anchor += 1) {
      const share = item.anchorWeights[vertex * 3 + anchor];
      if (!share) continue;
      const body = item.anchorVertices[vertex * 3 + anchor] * 4;
      for (let slot = 0; slot < 4; slot += 1) {
        const value = kit.weightValues[body + slot];
        if (!value) continue;
        const bone = kit.weightBones[body + slot];
        if (!sums[bone]) touched.push(bone);
        sums[bone] += (share * value) / 255;
      }
    }
    // Anchor weights can be negative (a vertex beyond its triangle); a bone left with none of its own drops out.
    const strongest = touched.filter((bone) => sums[bone] > 0).sort((a, b) => sums[b] - sums[a] || a - b).slice(0, 4);
    const total = strongest.reduce((sum, bone) => sum + sums[bone], 0);
    strongest.forEach((bone, slot) => {
      bones[vertex * 4 + slot] = bone;
      weights[vertex * 4 + slot] = total > 0 ? sums[bone] / total : slot === 0 ? 1 : 0;
    });
    if (!strongest.length) weights[vertex * 4] = 1;
    for (const bone of touched) sums[bone] = 0;
    touched.length = 0;
  }
  return { bones, weights };
};
