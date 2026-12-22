import { designPicture } from './designPictures';
import { designKey, designOf, designShape } from './designs';
import { BAND_FRAGMENT, DESIGN_FRAGMENT, LAYER_FRAGMENT, MARK_VERTEX, STROKE_FRAGMENT, TRACK_ACROSS, TRACK_STEP } from './markShaders';
import { TILES, placeOf, type Area } from './markReach';
import type { MarkLayer, Placed, Stroke, SubstanceId } from './skinMarks';
import type { Bench } from './skinPainter';
import { SKIN_WINDOWS, type SkinPart } from './skinParts';
import { FILL_VERTEX, TOOLS } from './skinShaders';
import type { SkinReach } from './skinReach';

/**
 * Draws the marks on a character's skin (skinMarks.ts) for the skin painter: layer by layer, into four pictures the
 * skin's own shaders read. Only what is asked for is drawn, so a brush can be followed.
 */

/** The marks of at most this many texels across are drawn at a time, and this many more round them for what is spread past an edge of the skin. */
export const MARKS_ACROSS = 1024;
export const MARKS_ROUND = 8;
const MARKS_SIZE = MARKS_ACROSS + 2 * MARKS_ROUND;

type Picture = 'ink' | 'coat' | 'flesh' | 'tone';
const PICTURES: readonly Picture[] = ['ink', 'coat', 'flesh', 'tone'];

/** Which picture each kind is kept in, and in which of its numbers; those with colours take all four. */
const KEPT: Readonly<Record<SubstanceId, readonly [Picture, readonly [number, number, number, number]][]>> = {
  ink: [['ink', [0, 0, 0, 0]]],
  birthmark: [['ink', [0, 0, 0, 0]]],
  paint: [['coat', [0, 0, 0, 0]]],
  dirt: [['coat', [0, 0, 0, 0]]],
  // Wet enough to shine, not to stand in drops.
  blood: [['coat', [0, 0, 0, 0]], ['flesh', [0, 0, 0, 0.5]]],
  scar: [['flesh', [1, 0, 0, 0]]],
  cut: [['flesh', [0, 1, 0, 0]]],
  burn: [['flesh', [0, 0, 1, 0]]],
  wet: [['flesh', [0, 0, 0, 1]]],
  pale: [['tone', [1, 0, 0, 0]]],
  bruise: [['tone', [0, 1, 0, 0]]],
  vein: [['tone', [0, 0, 1, 0]]],
};

const GRAINS: Readonly<Partial<Record<SubstanceId, number>>> = { birthmark: 1, blood: 2, dirt: 3, paint: 4 };
export const BLOOD_COLOUR = '#a5130b';

const STROKES = STROKE_FRAGMENT(TOOLS);

/** A colour in linear light as the pictures keep it: the square root of each part. */
const kept = (hex: string): [number, number, number] => [1, 3, 5].map((at) => {
  const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
  return Math.sqrt(value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
}) as [number, number, number];

export class MarkPainter {
  private readonly bench: Bench;
  private readonly reach: SkinReach;
  private readonly shape: WebGLVertexArrayObject;
  private readonly order: WebGLBuffer;
  private readonly whole: WebGLBuffer;
  private readonly wholeCount: number;
  private readonly pictures: Readonly<Record<Picture, WebGLTexture>>;
  private readonly layer: WebGLTexture;
  private readonly track: WebGLTexture;
  /** Designs as last drawn, by what they were drawn from. */
  private readonly designs = new Map<string, { texture: WebGLTexture; across: number }>();
  /** What was last drawn, so that pictures that show the same marks at the same size do not have them drawn twice. */
  private drawn: { layers: readonly MarkLayer[]; key: string } | null = null;

  constructor(bench: Bench, reach: SkinReach) {
    this.bench = bench;
    this.reach = reach;
    const { gl } = bench;
    const { corners, uvs, triangles } = reach.kit.body;
    const byCorner = (values: Float32Array) => {
      const out = new Float32Array(corners.length * 3);
      corners.forEach((vertex, corner) => { out.set(values.subarray(vertex * 3, vertex * 3 + 3), corner * 3); });
      return out;
    };
    this.shape = gl.createVertexArray()!;
    gl.bindVertexArray(this.shape);
    for (const [at, data, size] of [[0, uvs, 2], [1, byCorner(reach.kit.basePositions), 3], [3, byCorner(reach.facing), 3]] as const) {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
    }
    this.order = gl.createBuffer()!;
    this.whole = gl.createBuffer()!;
    this.wholeCount = triangles.length;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.whole);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, Uint16Array.from(triangles), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.pictures = Object.fromEntries(PICTURES.map((name) => [name, bench.texture(gl.RGBA8, MARKS_SIZE, false)])) as Record<Picture, WebGLTexture>;
    this.layer = bench.texture(gl.RGBA8, MARKS_SIZE, false);
    this.track = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.track);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, TRACK_ACROSS, 2);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }

  /** Draws every design some layers need that is not ready, before they are drawn. */
  async prepare(layers: readonly MarkLayer[]): Promise<void> {
    const { gl } = this.bench;
    const wanted = new Map<string, Placed>();
    for (const { placed, hidden } of layers) if (placed && !hidden) wanted.set(designKey(placed), placed);
    for (const [key, placed] of wanted) {
      if (this.designs.has(key)) continue;
      const picture = await designPicture(placed);
      if (this.designs.has(key)) continue;
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(picture.width, picture.height))) + 1, gl.RGBA8, picture.width, picture.height);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, picture.width, picture.height, gl.RGBA, gl.UNSIGNED_BYTE, picture.data);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, designOf(placed.design)?.band ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.designs.set(key, { texture, across: picture.width });
    }
    // Those of no layer any more are let go once there are many: one being coloured makes a new one with every change.
    if (this.designs.size > wanted.size + 12) {
      for (const [key, { texture }] of this.designs) {
        if (wanted.has(key)) continue;
        gl.deleteTexture(texture);
        this.designs.delete(key);
        if (this.designs.size <= wanted.size + 4) break;
      }
    }
  }

  /**
   * Draws some layers as a part's picture of `size` texels shows them in `area`, whose top left texel comes first in the
   * marks' own pictures (`rows` 1) or last but one row (`rows` -1, as a canvas has them). What the skin's shaders need to
   * read them is returned.
   */
  draw(layers: readonly MarkLayer[], part: SkinPart, size: number, area: Area, rows: 1 | -1): Record<string, WebGLTexture> {
    const { gl } = this.bench;
    const key = [part, size, area.x, area.y, area.width, area.height, rows].join();
    const read = { markInk: this.pictures.ink, markCoat: this.pictures.coat, markFlesh: this.pictures.flesh, markTone: this.pictures.tone };
    if (this.drawn?.key === key && this.drawn.layers.length === layers.length && this.drawn.layers.every((layer, at) => layer === layers[at])) return read;
    this.drawn = { layers, key };
    const [x, y] = [-area.x, rows > 0 ? -area.y : area.y + area.height - size];
    const into = (texture: WebGLTexture) => {
      this.bench.into(texture, MARKS_SIZE);
      gl.viewport(x, y, size, size);
      gl.scissor(0, 0, area.width, area.height);
    };
    gl.enable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    for (const picture of PICTURES) {
      into(this.pictures[picture]);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    const flat = { window: SKIN_WINDOWS[part], rows };

    // Where there is skin at all: beyond its edges marks are only spread.
    into(this.layer);
    gl.enable(gl.STENCIL_TEST);
    const outline = () => {
      gl.clearStencil(0);
      gl.clear(gl.STENCIL_BUFFER_BIT);
      gl.colorMask(false, false, false, false);
      gl.stencilFunc(gl.ALWAYS, 255, 255);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      this.bench.use(MARK_VERTEX, LAYER_FRAGMENT, { ...flat, nudge: [0, 0], layer: this.track, strength: 0, kept: [0, 0, 0, 0] });
      gl.bindVertexArray(this.shape);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.whole);
      gl.drawElements(gl.TRIANGLES, this.wholeCount, gl.UNSIGNED_SHORT, 0);
      gl.colorMask(true, true, true, true);
    };
    outline();
    let turn = 0;
    // Marks elsewhere on this part are passed over.
    const [columns, lines] = [[area.x, area.width], [area.y, area.height]].map(([from, long]) => [Math.max(0, from), Math.min(size, from + long) - 1].map((at) => Math.floor((at / size) * TILES)));
    const here = (tiles: ReadonlySet<number>): boolean => {
      for (let line = lines[0]; line <= lines[1]; line += 1) for (let column = columns[0]; column <= columns[1]; column += 1) if (tiles.has(line * TILES + column)) return true;
      return false;
    };

    for (const layer of layers) {
      into(this.layer);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.STENCIL_TEST);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      for (const mark of layer.placed ? [layer.placed] : layer.strokes) {
        const place = placeOf(this.reach, mark);
        for (const { side, corners, tiles } of place.sides) {
          const own = corners[part];
          if (!own.length || !here(tiles[part])) continue;
          const rubs = 'rub' in mark && mark.rub;
          gl.blendFunc(rubs ? gl.ZERO : gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          const [fragment, values] = 'points' in mark ? this.strokeValues(mark, layer.kind) : this.designValues(mark, layer.kind);
          if (turn === 254) {
            outline();
            turn = 0;
          }
          turn += 1;
          gl.bindVertexArray(this.shape);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.order);
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, own, gl.STREAM_DRAW);
          // On the skin itself, then a little past its edges where this mark has not been drawn yet.
          gl.stencilFunc(gl.EQUAL, 255, 255);
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
          this.bench.use(MARK_VERTEX, fragment, { ...flat, ...values, side, nudge: [0, 0] });
          gl.drawElements(gl.TRIANGLES, own.length, gl.UNSIGNED_SHORT, 0);
          gl.stencilFunc(gl.GREATER, turn, 255);
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
          for (let way = 0; way < 8; way += 1) {
            this.bench.use(MARK_VERTEX, fragment, { nudge: [(Math.cos((way * Math.PI) / 4) * 2.4) / size, (Math.sin((way * Math.PI) / 4) * 2.4) / size] });
            gl.drawElements(gl.TRIANGLES, own.length, gl.UNSIGNED_SHORT, 0);
          }
        }
      }
      gl.disable(gl.STENCIL_TEST);
      for (const [picture, number] of KEPT[layer.kind]) {
        into(this.pictures[picture]);
        const coloured = number.every((value) => value === 0);
        gl.blendEquation(coloured ? gl.FUNC_ADD : gl.MAX);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        this.bench.use(FILL_VERTEX, LAYER_FRAGMENT, { window: SKIN_WINDOWS.body, rows: 1, layer: this.layer, strength: layer.strength, kept: number });
        this.bench.fill();
      }
    }
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);
    return read;
  }

  private strokeValues({ points, size, soft, flow, colour }: Stroke, kind: SubstanceId): [string, Record<string, number | readonly number[] | WebGLTexture>] {
    const { gl } = this.bench;
    const data = new Float32Array(TRACK_ACROSS * 2 * 4);
    points.forEach((point, at) => data.set(point, at * 4));
    for (let first = 0, slot = TRACK_ACROSS * 4; first < points.length; first += TRACK_STEP, slot += 4) {
      const some = points.slice(first, first + TRACK_STEP + 1);
      const [low, high] = [Math.min, Math.max].map((most) => [0, 1, 2].map((axis) => most(...some.map((point) => point[axis]))));
      const middle = low.map((value, axis) => (value + high[axis]) / 2);
      data.set([...middle, Math.max(...some.map((point) => Math.hypot(...middle.map((value, axis) => point[axis] - value))))], slot);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.track);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TRACK_ACROSS, 2, gl.RGBA, gl.FLOAT, data);
    return [STROKES, { track: this.track, count: points.length, size: size / 100, soft, flow, colour: kept(kind === 'blood' ? BLOOD_COLOUR : colour), grain: GRAINS[kind] ?? 0 }];
  }

  private designValues(placed: Placed, kind: SubstanceId): [string, Record<string, number | readonly number[] | Float32Array | WebGLTexture>] {
    const design = this.designs.get(designKey(placed));
    if (!design) throw new Error('A design on the skin was not made ready to paint.');
    const { spot, round } = placeOf(this.reach, placed);
    const coloured = kind === 'ink' || kind === 'paint' || kind === 'birthmark';
    const laid = {
      design: design.texture, across: design.across, turned: [placed.flip ? 1 : 0, 0], flow: 1,
      ownColours: coloured ? 1 : 0, tint: kept(kind === 'blood' ? BLOOD_COLOUR : placed.colours[0] ?? '#4a3522'),
    };
    if (round) {
      const high = placed.size / 100;
      const repeats = Math.max(1, Math.round(round.length / (high * designShape(placed))));
      const turns = new Float32Array(Math.ceil(round.shares.length / 4) * 4);
      turns.set(round.shares);
      return [BAND_FRAGMENT, { ...laid, middle: round.middle, axis: round.axis, ahead: round.ahead, aside: round.aside, high, repeats, each: round.length / repeats, turns }];
    }
    const { at, right, up, out } = spot!;
    return [DESIGN_FRAGMENT, { ...laid, middle: at, right, up, ahead: out, extent: [placed.size / 200, placed.size / 200 / designShape(placed)] }];
  }
}
