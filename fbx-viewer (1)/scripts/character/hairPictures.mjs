// Works out two pictures from one of hair: its strands' light with the shine painted into it taken out, so highlights
// can move with the light instead, and which way its strands run. Node only; no packages.

/** @typedef {{ width: number, height: number, channels: number, data: Uint8Array }} Picture */

const toLinear = (byte) => {
  const value = byte / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
const toSrgbByte = (value) => Math.round(255 * Math.min(1, Math.max(0, value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055)));

/** How far in from an open edge of the mesh hair thins out, in texels. */
const EDGE_REACH = 9;

/**
 * Thins a hair style's coverage toward the open edges of its mesh, which would otherwise end in a hard line across the
 * forehead or over the layer below. `surface` has a vertex per corner, two texture positions per corner (v down) and triangles.
 */
export const thinAtEdges = (cover, surface) => {
  const { width, height } = cover;
  const { corners, uvs, triangles } = surface;
  const uses = new Map();
  for (let at = 0; at < triangles.length; at += 3) {
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const [from, to] = [triangles[at + a], triangles[at + b]];
      const key = [corners[from], corners[to]].sort((x, y) => x - y).join('/');
      const use = uses.get(key);
      if (use) use.count += 1;
      else uses.set(key, { from, to, count: 1 });
    }
  }
  const away = new Float32Array(width * height).fill(EDGE_REACH);
  for (const { from, to, count } of uses.values()) {
    if (count !== 1) continue;
    const [ax, ay, bx, by] = [uvs[from * 2] * width, uvs[from * 2 + 1] * height, uvs[to * 2] * width, uvs[to * 2 + 1] * height];
    const length = (bx - ax) ** 2 + (by - ay) ** 2;
    for (let y = Math.max(0, Math.floor(Math.min(ay, by) - EDGE_REACH)); y <= Math.min(height - 1, Math.max(ay, by) + EDGE_REACH); y += 1) {
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - EDGE_REACH)); x <= Math.min(width - 1, Math.max(ax, bx) + EDGE_REACH); x += 1) {
        const along = length > 0 ? Math.min(1, Math.max(0, ((x + 0.5 - ax) * (bx - ax) + (y + 0.5 - ay) * (by - ay)) / length)) : 0;
        const far = Math.hypot(x + 0.5 - ax - along * (bx - ax), y + 0.5 - ay - along * (by - ay));
        if (far < away[y * width + x]) away[y * width + x] = far;
      }
    }
  }
  return { ...cover, data: Uint8Array.from(cover.data, (value, at) => Math.round(value * (away[at] / EDGE_REACH))) };
};

/** The average of `values` within `radius` texels each way, along one axis, by running sums. */
const averageAlong = (values, width, height, radius, down) => {
  const out = new Float64Array(values.length);
  const lines = down ? width : height;
  const length = down ? height : width;
  const step = down ? width : 1;
  for (let line = 0; line < lines; line += 1) {
    const start = down ? line : line * width;
    let sum = 0;
    for (let at = 0; at < Math.min(length, radius); at += 1) sum += values[start + at * step];
    for (let at = 0; at < length; at += 1) {
      if (at + radius < length) sum += values[start + (at + radius) * step];
      if (at - radius - 1 >= 0) sum -= values[start + (at - radius - 1) * step];
      out[start + at * step] = sum / (2 * radius + 1);
    }
  }
  return out;
};

/** A soft blur: three box averages each way, close to a bell curve. */
const soften = (values, width, height, radius) => {
  let out = values;
  for (let pass = 0; pass < 3; pass += 1) out = averageAlong(averageAlong(out, width, height, radius, false), width, height, radius, true);
  return out;
};

/** How light the strands are on average, as the kit stores them (linear, 0 to 1). */
export const HAIR_SHADE_MEAN = 0.18;

/** How far across the strands a band of shine is averaged, and between samples, in texels. */
const BAND_REACH = 44;
const BAND_STEP = 4;
/** How much of the picture's broad light and dark is kept: some, so locks still stand apart. */
const BROAD_SHARE = 0.3;
/** The least and most a strand's light may be of the average. */
const SHADE_RANGE = [0.12, 3.2];

/**
 * The pictures of a hair style. `shade` is its light (one channel, sRGB) and `cover` how much of each texel its strands
 * cover, 0 to 255. Returns `shade`, evened out, and `strands`: red and green point across the strands (0 to 255 for -1
 * to 1, right and up the picture), blue is how sure that is. That is how glTF gives the direction a surface's
 * highlights are drawn out in, which for hair is across its strands.
 */
export const hairPictures = (shade, cover) => {
  const { width, height } = shade;
  const count = width * height;
  const light = new Float64Array(count);
  const inside = new Float64Array(count);
  for (let at = 0; at < count; at += 1) {
    light[at] = toLinear(shade.data[at]);
    inside[at] = cover.data[at] > 127 ? 1 : 0;
  }

  // Which way brightness changes most, averaged as doubled angles so opposite directions agree. Only change finer than a
  // lock counts: the edge of a painted band of shine runs across the strands and would turn the answer round. Texels at
  // an edge of the hair are left out too: what changes there is the edge.
  const fine = soften(light, width, height, 1);
  const lock = soften(light, width, height, 3);
  const detail = fine.map((value, at) => value / (lock[at] + 0.01));
  const even = new Float64Array(count);
  const slant = new Float64Array(count);
  const strength = new Float64Array(count);
  const EDGE = 5;
  for (let y = EDGE; y < height - EDGE; y += 1) {
    for (let x = EDGE; x < width - EDGE; x += 1) {
      const at = y * width + x;
      if (!inside[at] || !inside[at - EDGE] || !inside[at + EDGE] || !inside[at - EDGE * width] || !inside[at + EDGE * width]) continue;
      const gx = detail[at + 1] - detail[at - 1];
      const gy = detail[at + width] - detail[at - width];
      // Every texel has much the same say, however strong its change: the edge of a band of shine is strong but thin.
      const size = gx * gx + gy * gy;
      const say = 1 / (size + 4e-4);
      even[at] = (gx * gx - gy * gy) * say;
      slant[at] = 2 * gx * gy * say;
      strength[at] = size * say;
    }
  }
  const reaches = [[13, 1], [34, 0.3], [90, 0.12]].map(([radius, share]) => ({ share, values: [even, slant, strength].map((values) => soften(values, width, height, radius)) }));
  const acrossX = new Float64Array(count);
  const acrossY = new Float64Array(count);
  const sure = new Float64Array(count);
  for (let at = 0; at < count; at += 1) {
    // What the strands near a texel say, as far as they agree; where they do not, or there are none, those further off.
    let x = 0;
    let y = 0;
    let total = 0;
    for (const { share, values: [evens, slants, strengths] } of reaches) {
      const agreed = strengths[at] > 1e-9 ? Math.hypot(evens[at], slants[at]) / strengths[at] : 0;
      const say = strengths[at] > 1e-9 ? (share * agreed ** 2) / strengths[at] : 0;
      x += evens[at] * say;
      y += slants[at] * say;
      total += strengths[at] * say;
    }
    const angle = 0.5 * Math.atan2(y, x);
    acrossX[at] = Math.cos(angle);
    acrossY[at] = Math.sin(angle);
    sure[at] = total > 0 ? Math.min(1, Math.hypot(x, y) / total) : 0;
  }

  // The shine painted in lies in bands across the strands: the average along a band is the shine, and what differs
  // from it, strand by strand, is the hair.
  const soft = soften(light.map((value, at) => value * inside[at]), width, height, 2);
  const softInside = soften(inside, width, height, 2);
  const broad = soften(light.map((value, at) => value * inside[at]), width, height, 40);
  const broadInside = soften(inside, width, height, 40);
  const rimInside = soften(inside, width, height, 3);
  const evened = new Float64Array(count);
  let sum = 0;
  let weight = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * width + x;
      if (softInside[at] <= 1e-6) continue;
      let band = 0;
      let samples = 0;
      for (const way of [-1, 1]) {
        // Follows the strands' own turning, step by step.
        let px = x;
        let py = y;
        let dx = acrossX[at] * way;
        let dy = acrossY[at] * way;
        for (let reach = 0; reach <= BAND_REACH; reach += BAND_STEP) {
          const there = Math.min(height - 1, Math.max(0, Math.round(py))) * width + Math.min(width - 1, Math.max(0, Math.round(px)));
          if (softInside[there] < 0.2) break;
          band += soft[there];
          samples += softInside[there];
          const turn = acrossX[there] * dx + acrossY[there] * dy < 0 ? -1 : 1;
          dx = acrossX[there] * turn;
          dy = acrossY[there] * turn;
          px += dx * BAND_STEP;
          py += dy * BAND_STEP;
        }
      }
      const around = Math.max(1e-4, broad[at] / Math.max(1e-6, broadInside[at]));
      const shine = samples > 0.5 ? Math.max(0.1 * around, band / samples) : around;
      // The sources are cut out with a pale or dark rim, which would outline every lock: near an edge the light settles to the average.
      const rim = Math.min(1, Math.max(0, (rimInside[at] - 0.55) / 0.4));
      evened[at] = (1 + (Math.min(SHADE_RANGE[1], light[at] / shine) - 1) * (0.2 + 0.8 * rim)) * around ** BROAD_SHARE;
      sum += evened[at] * inside[at];
      weight += inside[at];
    }
  }
  const gain = HAIR_SHADE_MEAN / Math.max(1e-6, sum / Math.max(1, weight));
  const shadeOut = { width, height, channels: 1, data: new Uint8Array(count) };
  for (let at = 0; at < count; at += 1) {
    const value = softInside[at] > 1e-6 ? evened[at] * gain : HAIR_SHADE_MEAN;
    shadeOut.data[at] = toSrgbByte(Math.min(HAIR_SHADE_MEAN * SHADE_RANGE[1], Math.max(HAIR_SHADE_MEAN * SHADE_RANGE[0], value)));
  }

  // A direction and its opposite mean the same, but a texel halfway between them would mean nothing. On a coarse map,
  // spreading from the surest cell, each cell takes the one nearer its neighbour's; then each texel does as its cell.
  const CELL = 16;
  const cellsX = Math.ceil(width / CELL);
  const cellsY = Math.ceil(height / CELL);
  const cells = cellsX * cellsY;
  const cellX = new Float64Array(cells);
  const cellY = new Float64Array(cells);
  const cellSure = new Float64Array(cells);
  for (let cell = 0; cell < cells; cell += 1) {
    let x = 0;
    let y = 0;
    let total = 0;
    for (let py = 0; py < CELL; py += 2) {
      for (let px = 0; px < CELL; px += 2) {
        const at = Math.min(height - 1, Math.floor(cell / cellsX) * CELL + py) * width + Math.min(width - 1, (cell % cellsX) * CELL + px);
        const share = sure[at] * (inside[at] ? 1 : 0.01);
        x += (acrossX[at] ** 2 - acrossY[at] ** 2) * share;
        y += 2 * acrossX[at] * acrossY[at] * share;
        total += 1;
      }
    }
    const angle = 0.5 * Math.atan2(y, x);
    cellX[cell] = Math.cos(angle);
    cellY[cell] = Math.sin(angle);
    cellSure[cell] = Math.hypot(x, y) / total;
  }
  const settled = new Uint8Array(cells);
  const waiting = [{ cell: cellSure.reduce((best, value, cell) => (value > cellSure[best] ? cell : best), 0), from: -1, by: 0 }];
  while (waiting.length) {
    // The pair of neighbours that agree best, of those with one end settled.
    let best = 0;
    for (let at = 1; at < waiting.length; at += 1) if (waiting[at].by > waiting[best].by) best = at;
    const { cell, from } = waiting[best];
    waiting[best] = waiting[waiting.length - 1];
    waiting.pop();
    if (settled[cell]) continue;
    settled[cell] = 1;
    if (from >= 0 && cellX[cell] * cellX[from] + cellY[cell] * cellY[from] < 0) {
      cellX[cell] = -cellX[cell];
      cellY[cell] = -cellY[cell];
    }
    const x = cell % cellsX;
    for (const [next, open] of [[cell - 1, x > 0], [cell + 1, x < cellsX - 1], [cell - cellsX, cell >= cellsX], [cell + cellsX, cell < cells - cellsX]]) {
      if (!open || settled[next]) continue;
      waiting.push({ cell: next, from: cell, by: Math.abs(cellX[next] * cellX[cell] + cellY[next] * cellY[cell]) * Math.min(cellSure[next], cellSure[cell]) });
    }
  }
  for (let at = 0; at < count; at += 1) {
    const cell = Math.floor(Math.floor(at / width) / CELL) * cellsX + Math.floor((at % width) / CELL);
    if (acrossX[at] * cellX[cell] + acrossY[at] * cellY[cell] < 0) {
      acrossX[at] = -acrossX[at];
      acrossY[at] = -acrossY[at];
    }
  }
  // Half the size is plenty for something this smooth.
  const strands = { width: width >> 1, height: height >> 1, channels: 3, data: new Uint8Array((width >> 1) * (height >> 1) * 3) };
  for (let y = 0; y < strands.height; y += 1) {
    for (let x = 0; x < strands.width; x += 1) {
      const from = y * 2 * width + x * 2;
      let sx = 0;
      let sy = 0;
      let certain = 0;
      for (const at of [from, from + 1, from + width, from + width + 1]) {
        sx += acrossX[at];
        sy += acrossY[at];
        certain += sure[at] / 4;
      }
      const length = Math.hypot(sx, sy) || 1;
      const to = (y * strands.width + x) * 3;
      strands.data[to] = Math.round(127.5 + 127.5 * (sx / length));
      // Down the picture is down in the data, but up is what counts as positive.
      strands.data[to + 1] = Math.round(127.5 - 127.5 * (sy / length));
      strands.data[to + 2] = Math.round(255 * (0.35 + 0.65 * Math.min(1, certain * 1.4)));
    }
  }
  return { shade: shadeOut, strands };
};
