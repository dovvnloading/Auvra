import type { SurfaceFinder } from './finder';

/** Cloth has fewer vertices than this: the number of an edge, made of two of them, is then one that is quick to look up. */
export const MOST_VERTICES = 0x8000;

/**
 * Cloth laid out on a body's skin: even triangles, cut clean along its edges and seams. Each of its vertices is on a
 * triangle of the skin, as so much of each of that triangle's corners, so it can be put on any body of the kit's.
 */
export class ClothMesh {
  /** Three body vertices a vertex, and how much of each. */
  readonly on: number[] = [];
  readonly shares: number[] = [];
  /** Where each vertex is on the body it is laid out on, three numbers each. */
  readonly places: number[] = [];
  triangles: number[] = [];
  /** The edges that triangles are kept along: the cloth's own, found again after every cut, and its seams. */
  readonly seams = new Set<number>();
  private readonly body: Float32Array;

  constructor(body: Float32Array) {
    this.body = body;
  }

  get count(): number {
    return this.places.length / 3;
  }

  /** The number of an edge, whichever way it runs. */
  static edge(a: number, b: number): number {
    return a < b ? a * MOST_VERTICES + b : b * MOST_VERTICES + a;
  }

  static ends(edge: number): [number, number] {
    return [Math.floor(edge / MOST_VERTICES), edge % MOST_VERTICES];
  }

  add(on: readonly number[], shares: readonly number[]): number {
    const { body } = this;
    if (this.count >= MOST_VERTICES) throw new Error('This cloth is too fine to be cut.');
    for (let at = 0; at < 3; at += 1) {
      this.on.push(on[at]);
      this.shares.push(shares[at]);
    }
    for (let axis = 0; axis < 3; axis += 1) this.places.push(shares[0] * body[on[0] * 3 + axis] + shares[1] * body[on[1] * 3 + axis] + shares[2] * body[on[2] * 3 + axis]);
    return this.count - 1;
  }

  /** What each body vertex has so much of, at a vertex. */
  mix(values: ArrayLike<number>, vertex: number): number {
    const at = vertex * 3;
    return this.shares[at] * values[this.on[at]] + this.shares[at + 1] * values[this.on[at + 1]] + this.shares[at + 2] * values[this.on[at + 2]];
  }

  private set(vertex: number, on: readonly number[], shares: readonly number[]): void {
    const { body } = this;
    for (let at = 0; at < 3; at += 1) {
      this.on[vertex * 3 + at] = on[at];
      this.shares[vertex * 3 + at] = shares[at];
    }
    for (let axis = 0; axis < 3; axis += 1) this.places[vertex * 3 + axis] = shares[0] * body[on[0] * 3 + axis] + shares[1] * body[on[1] * 3 + axis] + shares[2] * body[on[2] * 3 + axis];
  }

  /** A place so far along from one vertex to another that share a triangle of the skin. */
  private between(a: number, b: number, along: number): { on: number[]; shares: number[] } {
    const mixed = new Map<number, number>();
    for (let at = 0; at < 3; at += 1) {
      const [first, second] = [this.shares[a * 3 + at] * (1 - along), this.shares[b * 3 + at] * along];
      if (first) mixed.set(this.on[a * 3 + at], (mixed.get(this.on[a * 3 + at]) ?? 0) + first);
      if (second) mixed.set(this.on[b * 3 + at], (mixed.get(this.on[b * 3 + at]) ?? 0) + second);
    }
    const most = [...mixed].sort((one, other) => other[1] - one[1]).slice(0, 3);
    const whole = most.reduce((sum, [, share]) => sum + share, 0);
    while (most.length < 3) most.push([most[0][0], 0]);
    return { on: most.map(([vertex]) => vertex), shares: most.map(([, share]) => share / whole) };
  }

  apart(a: number, b: number): number {
    const p = this.places;
    return Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
  }

  /** The triangles on each edge. */
  edges(): Map<number, number[]> {
    const { triangles } = this;
    const out = new Map<number, number[]>();
    for (let at = 0; at < triangles.length; at += 3) {
      for (let side = 0; side < 3; side += 1) {
        const edge = ClothMesh.edge(triangles[at + side], triangles[at + (side + 1) % 3]);
        const known = out.get(edge);
        if (known) known.push(at);
        else out.set(edge, [at]);
      }
    }
    return out;
  }

  /** Splits triangles where some of their edges have a new vertex in the middle. */
  private splitBy(middles: Map<number, number>): void {
    if (!middles.size) return;
    const next: number[] = [];
    const { triangles } = this;
    for (let at = 0; at < triangles.length; at += 3) {
      const corners = [triangles[at], triangles[at + 1], triangles[at + 2]];
      const middle = corners.map((corner, side) => middles.get(ClothMesh.edge(corner, corners[(side + 1) % 3])));
      const split = middle.filter((one) => one !== undefined).length;
      if (!split) next.push(...corners);
      else if (split === 3) next.push(corners[0], middle[0]!, middle[2]!, corners[1], middle[1]!, middle[0]!, corners[2], middle[2]!, middle[1]!, middle[0]!, middle[1]!, middle[2]!);
      else if (split === 1) {
        const side = middle.findIndex((one) => one !== undefined);
        const [a, b, c] = [corners[side], corners[(side + 1) % 3], corners[(side + 2) % 3]];
        next.push(a, middle[side]!, c, middle[side]!, b, c);
      } else {
        // The corner between the two split edges comes off; what is left is cut along its shorter way across.
        const whole = middle.findIndex((one) => one === undefined);
        const [a, b, c] = [corners[whole], corners[(whole + 1) % 3], corners[(whole + 2) % 3]];
        const [onB, onC] = [middle[(whole + 1) % 3]!, middle[(whole + 2) % 3]!];
        next.push(onB, c, onC);
        if (this.apart(a, onB) < this.apart(b, onC)) next.push(a, b, onB, a, onB, onC);
        else next.push(a, b, onC, b, onB, onC);
      }
    }
    for (const [edge, middle] of middles) {
      if (!this.seams.delete(edge)) continue;
      const [a, b] = ClothMesh.ends(edge);
      this.seams.add(ClothMesh.edge(a, middle)).add(ClothMesh.edge(middle, b));
    }
    this.triangles = next;
  }

  /** Splits every edge longer than `longest` in the middle, until none is. */
  refine(longest: number): void {
    for (let round = 0; round < 8; round += 1) {
      const middles = new Map<number, number>();
      for (const edge of this.edges().keys()) {
        const [a, b] = ClothMesh.ends(edge);
        if (this.apart(a, b) <= longest) continue;
        const { on, shares } = this.between(a, b, 0.5);
        middles.set(edge, this.add(on, shares));
      }
      if (!middles.size) return;
      this.splitBy(middles);
    }
  }

  /**
   * Cuts along where a value is 0, and says which edges run along the cut. Vertices close to it are moved onto it, those
   * on the cloth's edge or a seam only along that; a triangle it still crosses is split.
   */
  cut(valueOf: (vertex: number) => number): number[] {
    const values = Array.from({ length: this.count }, (_, vertex) => valueOf(vertex));
    const near = new Map<number, { other: number; along: number }>();
    const edges = this.edges();
    const { lines, meeting } = this.kept(edges);
    for (const edge of edges.keys()) {
      const [a, b] = ClothMesh.ends(edge);
      if (values[a] * values[b] >= 0) continue;
      const along = values[a] / (values[a] - values[b]);
      for (const [vertex, other, share] of [[a, b, along], [b, a, 1 - along]] as const) {
        if (meeting[vertex] && !(meeting[vertex] === 2 && lines.has(edge))) continue;
        if (share < 0.35 && share < (near.get(vertex)?.along ?? 1)) near.set(vertex, { other, along: share });
      }
    }
    const moved = [...near].map(([vertex, { other, along }]) => ({ vertex, place: this.between(vertex, other, along) }));
    for (const { vertex, place } of moved) {
      this.set(vertex, place.on, place.shares);
      values[vertex] = 0;
    }
    const middles = new Map<number, number>();
    for (const edge of this.edges().keys()) {
      const [a, b] = ClothMesh.ends(edge);
      if (values[a] * values[b] >= 0) continue;
      const { on, shares } = this.between(a, b, values[a] / (values[a] - values[b]));
      const vertex = this.add(on, shares);
      values[vertex] = 0;
      middles.set(edge, vertex);
    }
    this.splitBy(middles);
    return [...this.edges().keys()].filter((edge) => ClothMesh.ends(edge).every((vertex) => values[vertex] === 0));
  }

  /** Keeps only the triangles a test passes. */
  keep(passes: (a: number, b: number, c: number) => boolean): void {
    const { triangles } = this;
    const next: number[] = [];
    for (let at = 0; at < triangles.length; at += 3) if (passes(triangles[at], triangles[at + 1], triangles[at + 2])) next.push(triangles[at], triangles[at + 1], triangles[at + 2]);
    this.triangles = next;
    this.tidy();
  }

  /** Forgets vertices no triangle uses, and seams that are gone. */
  tidy(): Int32Array {
    const number = new Int32Array(this.count).fill(-1);
    let count = 0;
    for (const vertex of this.triangles) if (number[vertex] < 0) number[vertex] = count++;
    const [on, shares, places] = [this.on.slice(), this.shares.slice(), this.places.slice()];
    this.on.length = this.shares.length = this.places.length = count * 3;
    number.forEach((next, vertex) => {
      if (next < 0) return;
      for (let at = 0; at < 3; at += 1) {
        this.on[next * 3 + at] = on[vertex * 3 + at];
        this.shares[next * 3 + at] = shares[vertex * 3 + at];
        this.places[next * 3 + at] = places[vertex * 3 + at];
      }
    });
    this.triangles = this.triangles.map((vertex) => number[vertex]);
    const seams = [...this.seams];
    this.seams.clear();
    const known = this.edges();
    for (const seam of seams) {
      const [a, b] = ClothMesh.ends(seam).map((vertex) => number[vertex]);
      if (a >= 0 && b >= 0 && known.has(ClothMesh.edge(a, b))) this.seams.add(ClothMesh.edge(a, b));
    }
    return number;
  }

  /** Makes the triangles even, about `size` a side, keeping edges and seams where they are. `skin` finds places on the body. */
  even(size: number, skin: SurfaceFinder, skinTriangles: ArrayLike<number>, rounds = 5): void {
    for (let round = 0; round < rounds; round += 1) {
      this.refine(size * 1.4);
      // At first until hardly any are left to join: skin is made ten times as fine in some places as in others.
      for (let times = round ? 1 : 16; times && this.join(size * 0.72) > 8; times -= 1);
      this.turn();
      this.relax(skin, skinTriangles, size);
    }
    this.tidy();
  }

  /** The edges triangles are kept along, and by vertex how many of them meet there. */
  private kept(edges: Map<number, number[]>): { lines: Set<number>; meeting: Uint8Array } {
    const lines = new Set(this.seams);
    for (const [edge, on] of edges) if (on.length === 1) lines.add(edge);
    const meeting = new Uint8Array(this.count);
    for (const edge of lines) for (const vertex of ClothMesh.ends(edge)) meeting[vertex] += 1;
    return { lines, meeting };
  }

  private around(): number[][] {
    const around: number[][] = Array.from({ length: this.count }, () => []);
    this.triangles.forEach((vertex, at) => around[vertex].push(at - (at % 3)));
    return around;
  }

  /** Which way a triangle faces, as long as twice its area. */
  private facing(a: readonly number[], b: readonly number[], c: readonly number[]): [number, number, number] {
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  }

  private place(vertex: number): [number, number, number] {
    return [this.places[vertex * 3], this.places[vertex * 3 + 1], this.places[vertex * 3 + 2]];
  }

  /** Joins the ends of edges shorter than `shortest`, and tells how many it joined. */
  private join(shortest: number): number {
    let joined = 0;
    const edges = this.edges();
    const { lines, meeting } = this.kept(edges);
    const around = this.around();
    const { triangles } = this;
    const busy = new Uint8Array(this.count);
    const gone = new Uint8Array(triangles.length / 3);
    const beside = (vertex: number) => new Set(around[vertex].flatMap((at) => [triangles[at], triangles[at + 1], triangles[at + 2]]).filter((other) => other !== vertex));
    const short = [...edges.keys()].map((edge) => ({ edge, length: this.apart(...ClothMesh.ends(edge)) })).filter(({ length }) => length < shortest).sort((a, b) => a.length - b.length);
    for (const { edge } of short) {
      let [stays, goes] = ClothMesh.ends(edge);
      if (meeting[goes] && (!meeting[stays] || meeting[goes] !== 2)) [stays, goes] = [goes, stays];
      // A vertex on a line goes only along it, and one where lines meet or end stays.
      if (meeting[goes] && (!lines.has(edge) || meeting[goes] !== 2)) continue;
      const [ours, theirs] = [beside(stays), beside(goes)];
      if (busy[stays] || busy[goes] || [...ours, ...theirs].some((vertex) => busy[vertex])) continue;
      if ([...theirs].filter((vertex) => ours.has(vertex)).length !== edges.get(edge)!.length) continue;
      const to = this.place(stays);
      const turns = around[goes].some((at) => {
        const corners = [triangles[at], triangles[at + 1], triangles[at + 2]];
        if (corners.includes(stays)) return false;
        const before = this.facing(...corners.map((vertex) => this.place(vertex)) as [number[], number[], number[]]);
        const after = this.facing(...corners.map((vertex) => (vertex === goes ? to : this.place(vertex))) as [number[], number[], number[]]);
        // Which way a speck of a triangle faces says nothing.
        if (Math.hypot(...before) < 0.12 * shortest * shortest) return false;
        return before[0] * after[0] + before[1] * after[1] + before[2] * after[2] < 0.35 * Math.hypot(...before) * Math.hypot(...after);
      });
      if (turns) continue;
      for (const at of around[goes]) {
        if ([0, 1, 2].some((corner) => triangles[at + corner] === stays)) gone[at / 3] = 1;
        else for (let corner = 0; corner < 3; corner += 1) if (triangles[at + corner] === goes) triangles[at + corner] = stays;
      }
      for (const other of theirs) {
        if (other === stays || !lines.has(ClothMesh.edge(goes, other))) continue;
        if (this.seams.delete(ClothMesh.edge(goes, other))) this.seams.add(ClothMesh.edge(stays, other));
      }
      this.seams.delete(edge);
      joined += 1;
      for (const vertex of [...ours, ...theirs]) busy[vertex] = 1;
    }
    this.triangles = triangles.filter((_, at) => !gone[Math.floor(at / 3)]);
    this.tidy();
    return joined;
  }

  /** Turns the edge two triangles share where that leaves their vertices with more even numbers of edges. */
  private turn(): void {
    const edges = this.edges();
    const { lines, meeting } = this.kept(edges);
    const { triangles } = this;
    const degree = new Int16Array(this.count);
    for (const edge of edges.keys()) for (const vertex of ClothMesh.ends(edge)) degree[vertex] += 1;
    const known = new Set(edges.keys());
    const busy = new Uint8Array(triangles.length / 3);
    const off = (vertex: number, by: number) => Math.abs(degree[vertex] + by - (meeting[vertex] ? 4 : 6));
    for (const [edge, [one, two]] of edges) {
      if (two === undefined || lines.has(edge) || busy[one / 3] || busy[two / 3]) continue;
      const [a, b] = ClothMesh.ends(edge);
      const tip = (at: number) => [triangles[at], triangles[at + 1], triangles[at + 2]].find((vertex) => vertex !== a && vertex !== b)!;
      const [c, d] = [tip(one), tip(two)];
      if (c === d || known.has(ClothMesh.edge(c, d))) continue;
      const before = off(a, 0) + off(b, 0) + off(c, 0) + off(d, 0);
      const after = off(a, -1) + off(b, -1) + off(c, 1) + off(d, 1);
      if (after >= before) continue;
      // The first triangle runs from one end of the edge to the other in this order.
      const runs = [0, 1, 2].some((corner) => triangles[one + corner] === a && triangles[one + (corner + 1) % 3] === b);
      const [from, to] = runs ? [a, b] : [b, a];
      const was = this.facing(this.place(from), this.place(to), this.place(c));
      const [first, second] = [this.facing(this.place(from), this.place(d), this.place(c)), this.facing(this.place(d), this.place(to), this.place(c))];
      const agrees = (way: readonly number[]) => way[0] * was[0] + way[1] * was[1] + way[2] * was[2] > 0.3 * Math.hypot(...way) * Math.hypot(...was);
      if (!agrees(first) || !agrees(second)) continue;
      [triangles[one], triangles[one + 1], triangles[one + 2]] = [from, d, c];
      [triangles[two], triangles[two + 1], triangles[two + 2]] = [d, to, c];
      busy[one / 3] = busy[two / 3] = 1;
      known.delete(edge);
      known.add(ClothMesh.edge(c, d));
      degree[a] -= 1;
      degree[b] -= 1;
      degree[c] += 1;
      degree[d] += 1;
      // The edges of both have changed hands: neither is touched again this time round.
      for (const at of [one, two]) for (let side = 0; side < 3; side += 1) for (const beside of edges.get(ClothMesh.edge(triangles[at + side], triangles[at + (side + 1) % 3])) ?? []) busy[beside / 3] = 1;
    }
  }

  /** Moves each vertex along the skin to the middle of those beside it; one on a line, along the line. */
  private relax(skin: SurfaceFinder, skinTriangles: ArrayLike<number>, size: number): void {
    const edges = this.edges();
    const { lines, meeting } = this.kept(edges);
    const sums = new Float64Array(this.count * 4);
    const { places } = this;
    for (const edge of edges.keys()) {
      const [a, b] = ClothMesh.ends(edge);
      const line = lines.has(edge);
      for (const [vertex, other] of [[a, b], [b, a]]) {
        if (meeting[vertex] && !(line && meeting[vertex] === 2)) continue;
        for (let axis = 0; axis < 3; axis += 1) sums[vertex * 4 + axis] += places[other * 3 + axis];
        sums[vertex * 4 + 3] += 1;
      }
    }
    for (let vertex = 0; vertex < meeting.length; vertex += 1) {
      const number = sums[vertex * 4 + 3];
      if (!number) continue;
      const share = meeting[vertex] ? 0.5 : 0.85;
      const [x, y, z] = [0, 1, 2].map((axis) => places[vertex * 3 + axis] + (sums[vertex * 4 + axis] / number - places[vertex * 3 + axis]) * share);
      if (!skin.find(x, y, z, size * 1.5)) continue;
      const { triangle, shares } = skin.found;
      this.set(vertex, [0, 1, 2].map((corner) => skinTriangles[triangle * 3 + corner]), shares);
    }
  }
}
