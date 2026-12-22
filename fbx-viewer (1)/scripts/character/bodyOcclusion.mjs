// Works out how much open space each point of a surface sees, so light from all round can be kept out of nostrils,
// ears, the mouth and the gaps between fingers. Node only; no packages.

/** Rays cast from each point, and how far a surface still counts, in the surface's own units. */
const RAYS = 160;
const LEAF = 4;

/** Triangles in a tree of boxes, in plain arrays. */
const buildTree = (positions, triangles) => {
  const count = triangles.length / 3;
  const order = Uint32Array.from({ length: count }, (_, at) => at);
  const middles = new Float32Array(count * 3);
  for (let at = 0; at < count; at += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      middles[at * 3 + axis] = (positions[triangles[at * 3] * 3 + axis] + positions[triangles[at * 3 + 1] * 3 + axis] + positions[triangles[at * 3 + 2] * 3 + axis]) / 3;
    }
  }
  const boxes = [];
  /** Per node: the first child (the second follows its subtree), or -1; then where its triangles start and how many. */
  const nodes = [];
  const make = (start, end) => {
    const node = nodes.length;
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    const spread = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let at = start; at < end; at += 1) {
      for (let axis = 0; axis < 3; axis += 1) {
        for (let corner = 0; corner < 3; corner += 1) {
          const value = positions[triangles[order[at] * 3 + corner] * 3 + axis];
          if (value < box[axis]) box[axis] = value;
          if (value > box[axis + 3]) box[axis + 3] = value;
        }
        const middle = middles[order[at] * 3 + axis];
        if (middle < spread[axis]) spread[axis] = middle;
        if (middle > spread[axis + 3]) spread[axis + 3] = middle;
      }
    }
    boxes.push(box);
    nodes.push({ right: -1, start, end });
    if (end - start <= LEAF) return node;
    const axis = [0, 1, 2].reduce((widest, next) => (spread[next + 3] - spread[next] > spread[widest + 3] - spread[widest] ? next : widest), 0);
    order.subarray(start, end).sort((a, b) => middles[a * 3 + axis] - middles[b * 3 + axis]);
    const half = (start + end) >> 1;
    make(start, half);
    nodes[node].right = make(half, end);
    return node;
  };
  make(0, count);
  return { order, boxes: Float32Array.from(boxes.flat()), nodes };
};

/** How far along a ray the first triangle lies, or `reach` if none is nearer. */
const castRay = (tree, positions, triangles, origin, direction, reach) => {
  const inverse = direction.map((value) => 1 / (Math.abs(value) < 1e-12 ? 1e-12 : value));
  let nearest = reach;
  const stack = [0];
  while (stack.length) {
    const node = stack.pop();
    let enter = 0;
    let leave = nearest;
    for (let axis = 0; axis < 3; axis += 1) {
      const a = (tree.boxes[node * 6 + axis] - origin[axis]) * inverse[axis];
      const b = (tree.boxes[node * 6 + axis + 3] - origin[axis]) * inverse[axis];
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
    }
    if (enter > leave) continue;
    const { right, start, end } = tree.nodes[node];
    if (right >= 0) {
      stack.push(right, node + 1);
      continue;
    }
    for (let at = start; at < end; at += 1) {
      const [a, b, c] = [0, 1, 2].map((corner) => triangles[tree.order[at] * 3 + corner] * 3);
      const e1x = positions[b] - positions[a];
      const e1y = positions[b + 1] - positions[a + 1];
      const e1z = positions[b + 2] - positions[a + 2];
      const e2x = positions[c] - positions[a];
      const e2y = positions[c + 1] - positions[a + 1];
      const e2z = positions[c + 2] - positions[a + 2];
      const px = direction[1] * e2z - direction[2] * e2y;
      const py = direction[2] * e2x - direction[0] * e2z;
      const pz = direction[0] * e2y - direction[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const tx = origin[0] - positions[a];
      const ty = origin[1] - positions[a + 1];
      const tz = origin[2] - positions[a + 2];
      const u = (tx * px + ty * py + tz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y;
      const qy = tz * e1x - tx * e1z;
      const qz = tx * e1y - ty * e1x;
      const v = (direction[0] * qx + direction[1] * qy + direction[2] * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const far = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (far > 1e-5 && far < nearest) nearest = far;
    }
  }
  return nearest;
};

/**
 * How open each of the first `count` points is: 255 for one that sees nothing but open space, 0 for one shut in.
 * `triangles` are the surface's, by point; what lies further than `reach` counts as open, and what is nearer counts more.
 */
export const openness = (positions, triangles, count, reach) => {
  const tree = buildTree(positions, triangles);
  const normals = new Float64Array(positions.length);
  for (let at = 0; at < triangles.length; at += 3) {
    const [a, b, c] = [triangles[at] * 3, triangles[at + 1] * 3, triangles[at + 2] * 3];
    const ab = [0, 1, 2].map((axis) => positions[b + axis] - positions[a + axis]);
    const ac = [0, 1, 2].map((axis) => positions[c + axis] - positions[a + axis]);
    const normal = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    for (const point of [a, b, c]) for (let axis = 0; axis < 3; axis += 1) normals[point + axis] += normal[axis];
  }
  const out = new Uint8Array(count);
  for (let point = 0; point < count; point += 1) {
    const at = point * 3;
    const length = Math.hypot(normals[at], normals[at + 1], normals[at + 2]);
    if (!(length > 0)) {
      out[point] = 255;
      continue;
    }
    const n = [normals[at] / length, normals[at + 1] / length, normals[at + 2] / length];
    const side = Math.abs(n[1]) < 0.9 ? [n[2], 0, -n[0]] : [0, -n[2], n[1]];
    const sideLength = Math.hypot(...side);
    const t = side.map((value) => value / sideLength);
    const b = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
    const origin = [0, 1, 2].map((axis) => positions[at + axis] + n[axis] * 0.004);
    let open = 0;
    for (let ray = 0; ray < RAYS; ray += 1) {
      // Evenly spread over the half of space the point faces, more of them straight on, as light counts.
      const share = (ray + 0.5) / RAYS;
      const out2 = Math.sqrt(share);
      const turn = ray * 2.399963229728653;
      const up = Math.sqrt(1 - share);
      const direction = [0, 1, 2].map((axis) => t[axis] * out2 * Math.cos(turn) + b[axis] * out2 * Math.sin(turn) + n[axis] * up);
      const far = castRay(tree, positions, triangles, origin, direction, reach);
      open += (far / reach) ** 0.5;
    }
    out[point] = Math.round((255 * open) / RAYS);
  }
  return out;
};
