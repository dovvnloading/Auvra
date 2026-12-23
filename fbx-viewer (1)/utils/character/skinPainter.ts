import { AGE_ENDS, AGE_FORMS } from './ageLines';
import { WHISKERS } from './beard';
import { COILS_SIZE, STRANDS_DRAWN_FRAGMENT, STRANDS_VERTEX, STRAND_CORNER, strandDrawing } from './coilPictures';
import { coilyStyle } from './coilyHair';
import { cutCloth, type ClothCut } from './clothCut';
import { teethToPaint } from './dentistry';
import { fabricNamed, fabricNumber } from './tailor/fabrics';
import { MOST_TRIMS, TAILORED_COLOUR_FRAGMENT, TAILORED_LAYING_FRAGMENT, TAILORED_NORMAL_FRAGMENT, TAILORED_SURFACE_FRAGMENT, TAILORED_VERTEX, TRIMS } from './tailor/clothShader';
import { PIECES } from './tailor/cutting';
import { SOUP } from './tailor/sewing';
import type { TailoredCloth, TailoredLook } from './tailor/tailored';
import { CLOTH_PATTERNS, GARMENTS, isUndyed, type ClothLook, type ClothPart, type GarmentPart } from './clothLook';
import { BEARDS, MOST_STROKES, STUBBLE_PARTS, beardParts } from './detail';
import { dyedTone, fantasyColourKey, fantasyReliefKey, fantasyValues, pupilValues } from './fantasyShaders';
import { TUFTS } from './hairLocks';
import type { CharacterKit, KitItem } from './kit';
import { MARKS_ACROSS, MARKS_ROUND, MarkPainter } from './markPainter';
import { changedAreas, layersIn, sameLayers, type Area } from './markReach';
import { MOST_HOLES } from './piercedSkin';
import { SCALP_SIZE, scalpPicture } from './scalp';
import type { HairPainted } from './hairDye';
import { irisColours, type EyeLook, type SkinLook } from './skin';
import { NO_MARKS, type MarkLayer } from './skinMarks';
import { SKIN_PICTURES, SKIN_WINDOWS, type SkinPart, type SkinPicture } from './skinParts';
import { reachOf } from './skinReach';
import { EYE_MIDDLES, IRIS_SIZE } from './surface';
import { TEETH, type TeethLook } from './teeth';
import { SWATCHES_FRAGMENT, TEETH_COLOUR_FRAGMENT, TEETH_NORMAL_FRAGMENT, TEETH_RELIEF_FRAGMENT, TEETH_SURFACE_FRAGMENT, teethValues } from './teethShaders';
import { CLOTH_FRAGMENT, COLOUR_FRAGMENT, COPY_FRAGMENT, EYES_FRAGMENT, FILL_VERTEX, FLAT_BODY_VERTEX, HAIR_COLOUR_FRAGMENT, HAIR_COVER_FRAGMENT, HAIR_NORMAL_FRAGMENT, NORMAL_FRAGMENT, RELIEF_FRAGMENT, SPARE_FRAGMENT, STRANDS_FRAGMENT, STRANDS_START_FRAGMENT, SURFACE_FRAGMENT, TUFTS_FRAGMENT, WHISKERS_FRAGMENT } from './skinShaders';

/**
 * THE SKIN AND EYE PAINTER
 *
 * Paints a character's pictures on the graphics card: the stored skins mixed, then what pictures of that size cannot
 * hold (pores, fine lines, creased lips), what the hair and blood under the skin do to its colour, and how rough and
 * how sheltered each place is. The face has pictures of its own: the body's laid-out picture gives it a few hundred
 * texels across, too few to look at closely, so the part of the picture the face takes is painted again larger.
 */

/** Stored skins are this many texels across. */
const STORED_SIZE = 2048;

const PICTURE_SIZES: Readonly<Record<SkinPicture, number>> = { colour: 2048, normal: 2048, surface: 1024 };
/** With anything put on it by hand the body's colour is painted this large: the fine lines of a tattoo need it. The face's shows a ninth as much in as many texels. */
const MARKED_SIZE = 4096;
/** How many texels across one of the skin's pictures is; `fine` for skin with marks on it. */
export const skinPictureSize = (part: SkinPart, picture: SkinPicture, fine: boolean): number => (fine && part === 'body' && picture === 'colour' ? MARKED_SIZE : PICTURE_SIZES[picture]);
const EYES_SIZE = 1024;
/** The tables shaders look chance numbers up in (TOOLS): so many cells each way, and where they stay bound, past the pictures any shader is given. */
const CHANCES_ACROSS = 64;
const CHANCE_UNITS = { grainTable: 14, scatterTable: 15 } as const;
/** The lists handed to a shader whose entries are four numbers each; every other list's are two. */
const LISTS_OF_FOUR: ReadonlySet<string> = new Set(['strokes', 'rootPlaces', 'rootWays', 'holes', 'holeKinds', 'ageEnds', 'ageForms', 'toothWork', 'toothOwn', 'toothTint', 'gemColours', 'turns', 'finishes', 'folds', 'trims', 'trimForms', 'trimColours', 'closings', 'closingColours']);
const HAIR_SIZE = 2048;
const TUFTS_SIZE = 1024;
/** Larger than the stored pictures of clothes, so that a pattern printed on one is sharp. */
const CLOTH_SIZE = 2048;

export type HairPicture = 'colour' | 'normal' | 'cover';
export const HAIR_PICTURES: readonly HairPicture[] = ['colour', 'normal', 'cover'];
const HAIR_FRAGMENTS: Readonly<Record<HairPicture, string>> = { colour: HAIR_COLOUR_FRAGMENT, normal: HAIR_NORMAL_FRAGMENT, cover: HAIR_COVER_FRAGMENT };

const TAILORED_PICTURES: Readonly<Record<SkinPicture, string>> = { colour: TAILORED_COLOUR_FRAGMENT, normal: TAILORED_NORMAL_FRAGMENT, surface: TAILORED_SURFACE_FRAGMENT };

const linear = (hex: string): [number, number, number] => [1, 3, 5].map((at) => {
  const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}) as [number, number, number];

type Values = Record<string, number | readonly number[] | Float32Array | WebGLTexture>;
const hairValues = ({ colour, grey, among }: HairPainted): Values => ({ colour: linear(colour), grey, among });

interface Program { handle: WebGLProgram; places: Map<string, WebGLUniformLocation | null> }

/** Something laid out flat, as its picture has it, ready to be drawn. */
interface Flat { shape: WebGLVertexArrayObject; count: number; wide: boolean; vertex?: string }

/** A stretch of a flat thing's triangles, and what it is drawn with. */
interface FlatRun { start: number; count: number; values: Values }

/** Chance numbers, 0 to 255 and four to a cell, the same every time. */
const chanceNumbers = (): Uint8Array => {
  const numbers = new Uint8Array(CHANCES_ACROSS ** 3 * 4);
  let state = 0x2f6e2b1;
  for (let at = 0; at < numbers.length; at += 1) {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    numbers[at] = (mixed ^ (mixed >>> 14)) >>> 24;
  }
  return numbers;
};

/** With each cell's first number, those of the next cell across, the next up, and the one both across and up. */
const withNext = (numbers: Uint8Array): Uint8Array => {
  const [side, last] = [CHANCES_ACROSS, CHANCES_ACROSS - 1];
  const out = new Uint8Array(numbers.length);
  for (let z = 0; z < side; z += 1) for (let y = 0; y < side; y += 1) for (let x = 0; x < side; x += 1) {
    for (let corner = 0; corner < 4; corner += 1) {
      out[(x + side * (y + side * z)) * 4 + corner] = numbers[(((x + (corner & 1)) & last) + side * (((y + (corner >> 1)) & last) + side * z)) * 4];
    }
  }
  return out;
};

/** Everything the painter keeps on the graphics card. */
export class Bench {
  readonly gl: WebGL2RenderingContext;
  readonly mixed: WebGLTexture;
  readonly relief: Record<SkinPart, { texture: WebGLTexture; key: string; marks: readonly MarkLayer[] }>;
  /** The hair style last made ready: its stored pictures and the strands grown for it. */
  hair: { id: string; shade: WebGLTexture; across: WebGLTexture; cover: WebGLTexture; strands: WebGLTexture } | null = null;
  private readonly programs = new Map<string, Program>();
  private readonly frame: WebGLFramebuffer;
  /** The tailored garment last laid: its cloth, what it was laid as, and the three sheets it is on. */
  laid: { cloth: TailoredCloth; key: string; flat: Flat; sheets: [WebGLTexture, WebGLTexture, WebGLTexture]; frame: WebGLFramebuffer } | null = null;
  /** What marks where something has been drawn already, by the size of the textures it is for: it has to be of their size. */
  private readonly drawn = new Map<number, WebGLRenderbuffer>();
  private readonly body: Flat;
  /** The kit's teeth, laid out once they are first painted. */
  teeth: { flat: Flat; gumLines: readonly number[] } | null = null;
  /** The strands of the picture coily hair wears, and the scalps of the styles worn so far. */
  coils: Flat | null = null;
  readonly scalps = new Map<string, WebGLTexture>();
  private readonly nothing: WebGLVertexArrayObject;
  /** The garments last painted, by where they are worn: each one's stored picture and how it is cut. */
  readonly garments = new Map<string, { id: string; picture: WebGLTexture; cut: ClothCut; flat: Flat }>();

  constructor(gl: WebGL2RenderingContext, kit: CharacterKit) {
    this.gl = gl;
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('This computer\'s graphics card cannot paint skin.');
    this.frame = gl.createFramebuffer()!;
    this.nothing = gl.createVertexArray()!;
    this.mixed = this.texture(gl.RGBA8, STORED_SIZE, true);
    this.relief = {
      face: { texture: this.texture(gl.RGBA16F, PICTURE_SIZES.normal, false), key: '', marks: NO_MARKS },
      body: { texture: this.texture(gl.RGBA16F, PICTURE_SIZES.normal, false), key: '', marks: NO_MARKS },
    };

    const { corners, uvs, triangles } = kit.body;
    const places = new Float32Array(corners.length * 3);
    const openness = new Uint8Array(corners.length);
    corners.forEach((vertex, corner) => {
      places.set(kit.basePositions.subarray(vertex * 3, vertex * 3 + 3), corner * 3);
      openness[corner] = kit.openness[vertex];
    });
    this.body = this.flat(uvs, places, triangles, openness);
    const numbers = chanceNumbers();
    this.chances(CHANCE_UNITS.grainTable, withNext(numbers));
    this.chances(CHANCE_UNITS.scatterTable, numbers);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DITHER);
  }

  private chances(unit: number, numbers: Uint8Array): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_3D, gl.createTexture());
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, CHANCES_ACROSS, CHANCES_ACROSS, CHANCES_ACROSS);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, CHANCES_ACROSS, CHANCES_ACROSS, CHANCES_ACROSS, gl.RGBA, gl.UNSIGNED_BYTE, numbers);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Lays something out flat: by corner, where it is in its picture and a place of three numbers. */
  flat(uvs: Float32Array, places: Float32Array, triangles: Uint16Array | Uint32Array, openness?: Uint8Array): Flat {
    const { gl } = this;
    const shape = gl.createVertexArray()!;
    gl.bindVertexArray(shape);
    const attribute = (at: number, data: Float32Array | Uint8Array, size: number, type: number) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, type, type === gl.UNSIGNED_BYTE, 0, 0);
    };
    attribute(0, uvs, 2, gl.FLOAT);
    attribute(1, places, 3, gl.FLOAT);
    if (openness) attribute(2, openness, 1, gl.UNSIGNED_BYTE);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, triangles, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { shape, count: triangles.length, wide: triangles instanceof Uint32Array };
  }

  /** Lays tailored cloth out flat, from what `sew` worked out. */
  sewn(soup: Float32Array): Flat {
    const { gl } = this;
    const shape = gl.createVertexArray()!;
    gl.bindVertexArray(shape);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, soup, gl.STATIC_DRAW);
    for (const [at, size, from] of [[0, 2, 0], [1, 3, 2], [2, 4, 5], [3, 4, 9], [4, 1, 13]]) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, SOUP * 4, from * 4);
    }
    const count = soup.length / SOUP;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, Uint32Array.from({ length: count }, (_, corner) => corner), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { shape, count, wide: true, vertex: TAILORED_VERTEX };
  }

  /** Makes the strands of coily hair ready to be drawn. */
  strands(): Flat {
    const { gl } = this;
    const { corners, order } = strandDrawing();
    const shape = gl.createVertexArray()!;
    gl.bindVertexArray(shape);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    for (const [at, size, from] of [[0, 2, 0], [1, 4, 2], [2, 2, 6], [3, 2, 8]]) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, STRAND_CORNER * 4, from * 4);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { shape, count: order.length, wide: true };
  }

  /** The scalp of a style with a hairline or partings of its own. */
  scalp(id: string, kit: CharacterKit): WebGLTexture | null {
    const style = coilyStyle(id);
    if (!style) return null;
    let texture = this.scalps.get(id);
    if (!texture) {
      const { gl } = this;
      const picture = scalpPicture(kit, style.cover);
      texture = this.texture(gl.R8, SCALP_SIZE, true);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SCALP_SIZE, SCALP_SIZE, gl.RED, gl.UNSIGNED_BYTE, picture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.generateMipmap(gl.TEXTURE_2D);
      this.scalps.set(id, texture);
    }
    return texture;
  }

  texture(format: number, size: number, mipmaps: boolean): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, mipmaps ? Math.floor(Math.log2(size)) + 1 : 1, format, size, size);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  /** Makes a program current, building it the first time. */
  use(vertex: string, fragment: string, values: Values): void {
    const { gl } = this;
    const name = vertex + fragment;
    let program = this.programs.get(name);
    if (!program) {
      const handle = gl.createProgram()!;
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(handle, shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`The skin painter could not start: ${gl.getShaderInfoLog(shader) ?? ''}`);
      }
      for (const [at, attributes] of [['uv'], ['place', 'strand'], ['openness', 'edges', 'lines'], ['leaning', 'facing', 'cloth'], ['piece']].entries()) for (const attribute of attributes) gl.bindAttribLocation(handle, at, attribute);
      gl.linkProgram(handle);
      if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`The skin painter could not start: ${gl.getProgramInfoLog(handle) ?? ''}`);
      program = { handle, places: new Map() };
      this.programs.set(name, program);
      gl.useProgram(handle);
      for (const [table, unit] of Object.entries(CHANCE_UNITS)) gl.uniform1i(gl.getUniformLocation(handle, table), unit);
      gl.uniform1i(gl.getUniformLocation(handle, 'cells'), 27);
    }
    gl.useProgram(program.handle);
    let unit = 0;
    for (const [key, value] of Object.entries(values)) {
      if (!program.places.has(key)) program.places.set(key, gl.getUniformLocation(program.handle, key));
      const place = program.places.get(key) ?? null;
      if (value instanceof WebGLTexture) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, value);
        gl.uniform1i(place, unit);
        unit += 1;
      } else if (value instanceof Float32Array) {
        if (value.length === 0) continue;
        if (LISTS_OF_FOUR.has(key)) gl.uniform4fv(place, value);
        else gl.uniform2fv(place, value);
      } else if (typeof value === 'number') gl.uniform1f(place, value);
      else if (value.length === 2) gl.uniform2f(place, value[0], value[1]);
      else if (value.length === 3) gl.uniform3f(place, value[0], value[1], value[2]);
      else gl.uniform4f(place, value[0], value[1], value[2], value[3]);
    }
  }

  /** Lays tailored cloth on its sheets, which stay as they are until it or how it lies changes. */
  lay(cloth: TailoredCloth, key: string, values: Values): { flat: Flat; sheets: Values } {
    const { gl } = this;
    if (!this.laid) {
      const sheets = [this.texture(gl.RGBA16F, CLOTH_SIZE, false), this.texture(gl.RGBA8, CLOTH_SIZE, false), this.texture(gl.RGBA8, CLOTH_SIZE, false)] as [WebGLTexture, WebGLTexture, WebGLTexture];
      this.laid = { cloth, key: '', flat: this.sewn(cloth.sewn.soup), sheets, frame: gl.createFramebuffer()! };
      this.into(sheets[0], CLOTH_SIZE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.laid.frame);
      sheets.forEach((sheet, at) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + at, gl.TEXTURE_2D, sheet, 0));
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, this.drawn.get(CLOTH_SIZE)!);
      gl.drawBuffers(sheets.map((_, at) => gl.COLOR_ATTACHMENT0 + at));
    }
    const { laid } = this;
    if (laid.cloth !== cloth) {
      gl.deleteVertexArray(laid.flat.shape);
      Object.assign(laid, { cloth, key: '', flat: this.sewn(cloth.sewn.soup) });
    }
    if (laid.key !== key) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, laid.frame);
      gl.viewport(0, 0, CLOTH_SIZE, CLOTH_SIZE);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.drawFlat(laid.flat, TAILORED_LAYING_FRAGMENT, CLOTH_SIZE, [{ start: 0, count: laid.flat.count, values }]);
      laid.key = key;
    }
    return { flat: laid.flat, sheets: { threads: laid.sheets[0], other: laid.sheets[1], rest: laid.sheets[2] } };
  }

  /** What is drawn next goes into a texture, or with null onto the canvas. */
  into(texture: WebGLTexture | null, size: number): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, texture ? this.frame : null);
    if (texture) {
      let drawn = this.drawn.get(size);
      if (!drawn) {
        drawn = gl.createRenderbuffer()!;
        gl.bindRenderbuffer(gl.RENDERBUFFER, drawn);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, size, size);
        this.drawn.set(size, drawn);
      }
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, drawn);
    }
    gl.viewport(0, 0, size, size);
  }

  fill(): void {
    this.gl.bindVertexArray(this.nothing);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  drawBody(fragment: string, size: number, values: Values): void {
    this.drawFlat(this.body, fragment, size, [{ start: 0, count: this.body.count, values }]);
  }

  /** Draws something laid out flat, then again moved a little each way where nothing is drawn yet, so each piece's edge is spread past itself. */
  drawFlat({ shape, wide, vertex = FLAT_BODY_VERTEX }: Flat, fragment: string, size: number, runs: readonly FlatRun[]): void {
    const { gl } = this;
    const draw = (x: number, y: number) => {
      const nudge = [(x * 2) / size, (y * 2) / size];
      runs.forEach(({ start, count, values }, at) => {
        // One run's values stay as they were set; several take turns.
        this.use(vertex, fragment, runs.length > 1 || (x === 0 && y === 0 && at === 0) ? { ...values, nudge } : { nudge });
        gl.bindVertexArray(shape);
        gl.drawElements(gl.TRIANGLES, count, wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, start * (wide ? 4 : 2));
      });
    };
    gl.enable(gl.STENCIL_TEST);
    gl.clearStencil(0);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.stencilFunc(gl.NOTEQUAL, 1, 1);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    draw(0, 0);
    for (const reach of [1.5, 3, 6]) {
      for (let way = 0; way < 8; way += 1) draw(Math.cos((way * Math.PI) / 4) * reach, Math.sin((way * Math.PI) / 4) * reach);
    }
    gl.disable(gl.STENCIL_TEST);
  }
}

const layersKey = (layers: readonly [string, number][]): string => layers.map(([name, weight]) => `${name}:${weight.toFixed(4)}`).join('|');

/** What each skin picture is painted from but for the marks on it (layersIn has those): a picture whose key has not changed is not painted again. */
export const skinPictureKey = (look: SkinLook, picture: SkinPicture): string => {
  const relief = `${look.scalp ? 'haired' : ''}/${layersKey(look.layers)}/${look.old.toFixed(3)}/${look.moles.toFixed(3)}/${look.arrangement}/${look.scars.join()}/${look.holes.map((value) => Math.round(value * 1e4)).join()}/${[look.nature[0], look.nature[3], look.weather[1], look.weather[2], look.worn[1], look.nails[1]].map((value) => value.toFixed(3)).join()}/${fantasyReliefKey(look.fantasy)}`;
  if (picture === 'normal') return `${relief}/${look.gloss.toFixed(3)}`;
  if (picture === 'surface') return `${relief}/${look.gloss.toFixed(3)}/${look.stubble}/${look.beard}`;
  const { hairColour, roots, scalp, flush, freckles, eyeliner, stubble, beard, beardColour, lipstick, eyeshadow, blush, nails, nature, weather, worn } = look;
  return JSON.stringify([relief, fantasyColourKey(look.fantasy), look.tone.toFixed(3), hairColour, roots, scalp, flush, freckles, eyeliner, stubble, beard, stubble || beard ? beardColour : '', nature, weather, worn, ...[lipstick, eyeshadow, blush, nails].map((made) => (made[1] ? made : 0))]);
};

/** A colour of make-up in linear light, and how much of it. */
const madeUp = ([colour, amount]: readonly [string, number]): number[] => [...linear(colour), amount];

export class SkinPainter {
  private readonly kit: CharacterKit;
  private readonly urlOf: (name: string) => string;
  private readonly stored = new Map<string, Promise<ImageBitmap>>();
  private canvas: OffscreenCanvas | null = null;
  private bench: Bench | null = null;
  /** Draws what is put on the skin by hand, once there is any. */
  private marker: MarkPainter | null = null;
  private mixedKey = '';
  private latest = 0;
  private latestHair = 0;

  constructor(kit: CharacterKit, urlOf: (name: string) => string) {
    this.kit = kit;
    this.urlOf = urlOf;
  }

  private storedPicture(name: string): Promise<ImageBitmap> {
    let picture = this.stored.get(name);
    if (!picture) {
      picture = fetch(this.urlOf(name))
        .then((response) => {
          if (!response.ok) throw new Error(`The picture ${name} of the character kit could not be loaded.`);
          return response.blob();
        })
        .then((blob) => createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }));
      picture.catch(() => this.stored.delete(name));
      this.stored.set(name, picture);
    }
    return picture;
  }

  /** The canvas and what is on the graphics card, made on first use and again if the card drops them. */
  private start(): Bench {
    if (this.bench && !this.bench.gl.isContextLost()) return this.bench;
    this.canvas = new OffscreenCanvas(8, 8);
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('The skin could not be painted: this computer offers no WebGL.');
    this.mixedKey = '';
    this.marker = null;
    this.bench = new Bench(gl, this.kit);
    return this.bench;
  }

  /** Loads the stored skins a look mixes and mixes them, and makes the designs on it ready. False if a later call took over meanwhile. */
  async prepare(look: SkinLook): Promise<boolean> {
    const ticket = ++this.latest;
    const pictures = await Promise.all(look.layers.map(([name]) => this.storedPicture(name)));
    if (ticket !== this.latest) return false;
    const bench = this.start();
    if (look.marks.length) {
      this.marker ??= new MarkPainter(bench, reachOf(this.kit));
      await this.marker.prepare(look.marks);
      if (ticket !== this.latest) return false;
    }
    const key = layersKey(look.layers);
    if (key === this.mixedKey) return true;
    const { gl } = bench;
    bench.into(bench.mixed, STORED_SIZE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    let total = 0;
    look.layers.forEach(([, weight], at) => {
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pictures[at]);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      // Each layer over the ones before at its share of the weight so far gives every layer its share of the whole.
      total += weight;
      bench.use(FILL_VERTEX, COPY_FRAGMENT, { picture: texture, share: weight / total, window: SKIN_WINDOWS.body, rows: 1 });
      bench.fill();
      gl.deleteTexture(texture);
    });
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, bench.mixed);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.mixedKey = key;
    return true;
  }

  /** The canvas at a size, ready to be drawn on. */
  private sized(bench: Bench, width: number, height = width): OffscreenCanvas {
    const canvas = this.canvas!;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    bench.into(null, width);
    return canvas;
  }

  /**
   * Draws `area` of a part's picture of `size` texels with the marks there. Into a texture, which holds all of the
   * picture, or with null into a canvas of the area's own size.
   */
  private drawArea(bench: Bench, into: WebGLTexture | null, part: SkinPart, size: number, area: Area, marks: readonly MarkLayer[], draw: (values: Values) => void): void {
    const { gl } = bench;
    const bottom = area.y + area.height;
    const step = marks.length ? MARKS_ACROSS : size;
    for (let top = area.y; top < bottom; top += step) {
      for (let left = area.x; left < area.x + area.width; left += step) {
        const [width, height] = [Math.min(step, area.x + area.width - left), Math.min(step, bottom - top)];
        let values: Values = { marked: 0, markInk: bench.mixed, markCoat: bench.mixed, markFlesh: bench.mixed, markTone: bench.mixed };
        if (marks.length) {
          const round: Area = { x: left - MARKS_ROUND, y: top - MARKS_ROUND, width: width + 2 * MARKS_ROUND, height: height + 2 * MARKS_ROUND };
          const markFrom = into ? [round.x, round.y] : [round.x - area.x, bottom - round.y - round.height];
          values = { marked: 1, ...this.marker!.draw(marks, part, size, round, into ? 1 : -1), markFrom, drawnSize: size };
        }
        bench.into(into, size);
        gl.enable(gl.SCISSOR_TEST);
        if (into) gl.scissor(left, top, width, height);
        else {
          gl.viewport(-area.x, bottom - size, size, size);
          gl.scissor(left - area.x, bottom - top - height, width, height);
        }
        draw(values);
        gl.disable(gl.SCISSOR_TEST);
      }
    }
  }

  /**
   * Paints one of the skin's pictures, as the look `prepare` was last called with has it, or an area of it. The canvas
   * returned is the painter's own and holds the picture until the next one: copy it or take its image at once. `fine`
   * paints it as large as one with marks on it though it has none.
   *
   * The colour asks only where pores are, which is the same on every skin, so it does without up-to-date relief: that is
   * worked out again for the pictures that show it. Dragging a skin tone then paints one picture, not three.
   */
  paint(look: SkinLook, part: SkinPart, picture: SkinPicture, { fine = false, area }: { fine?: boolean; area?: Area } = {}): OffscreenCanvas {
    const bench = this.start();
    const window = SKIN_WINDOWS[part];
    const relief = bench.relief[part];
    const strokes = new Float32Array(MOST_STROKES * 4);
    const widths = new Float32Array(MOST_STROKES * 2);
    for (let at = 0; at * 6 < look.scars.length; at += 1) {
      strokes.set(look.scars.slice(at * 6, at * 6 + 4), at * 4);
      widths.set(look.scars.slice(at * 6 + 4, at * 6 + 6), at * 2);
    }
    const marks = { moles: look.moles, arrangement: look.arrangement, strokes, widths, strokeCount: look.scars.length / 6 };
    const [holes, holeKinds] = [new Float32Array(MOST_HOLES * 4), new Float32Array(MOST_HOLES * 4)];
    for (let at = 0; at * 8 < look.holes.length; at += 1) {
      holes.set(look.holes.slice(at * 8, at * 8 + 4), at * 4);
      holeKinds.set(look.holes.slice(at * 8 + 4, at * 8 + 8), at * 4);
    }
    const pierced = { holes, holeKinds, holeCount: look.holes.length / 8 };
    const natural = { nature: look.nature, weather: look.weather, worn: look.worn, polish: madeUp(look.nails), ...fantasyValues(look.fantasy) };
    const reliefKey = skinPictureKey(look, 'normal');
    const raised = picture === 'colour' && relief.key ? relief.marks : layersIn(this.kit, look.marks, part, 'surface');
    if (picture === 'colour' ? !relief.key : relief.key !== reliefKey || !sameLayers(relief.marks, raised)) {
      const size = PICTURE_SIZES.normal;
      const whole: Area = { x: 0, y: 0, width: size, height: size };
      // Where only marks are new, only the skin they are on is worked out again.
      const areas = relief.key === reliefKey ? changedAreas(reachOf(this.kit), relief.marks, raised, part, size) ?? [whole] : [whole];
      for (const one of areas) {
        this.drawArea(bench, relief.texture, part, size, one, raised, (values) => {
          bench.use(FILL_VERTEX, SPARE_FRAGMENT, { skin: bench.mixed, plain: [0, 0.55, 0, 0], usesSkin: 0, window, rows: 1 });
          bench.fill();
          bench.drawBody(RELIEF_FRAGMENT, size, { skin: bench.mixed, old: look.old, haired: look.scalp ? 1 : 0, gloss: look.gloss, ...marks, ...pierced, ageEnds: AGE_ENDS, ageForms: AGE_FORMS, ...natural, window, rows: 1, ...values });
        });
      }
      relief.key = reliefKey;
      relief.marks = raised;
    }
    const shown = picture === 'colour' ? layersIn(this.kit, look.marks, part, picture) : NO_MARKS;
    const size = skinPictureSize(part, picture, fine || shown.length > 0 || look.nature[1] > 0 || look.nails[1] > 0);
    const canvas = this.sized(bench, area?.width ?? size, area?.height ?? size);
    const plain = picture === 'normal' ? [0.5, 0.5, 1, 1] : [1, 0.55, 0, 1];
    const spare = () => {
      bench.use(FILL_VERTEX, SPARE_FRAGMENT, { skin: bench.mixed, plain, usesSkin: picture === 'colour' ? 1 : 0, window, rows: -1 });
      bench.fill();
    };
    const drawn = area ?? { x: 0, y: 0, width: size, height: size };
    const stubble = beardParts(STUBBLE_PARTS, look.stubble);
    const beard = beardParts(BEARDS.find(({ id }) => id === look.beard)?.parts ?? {});
    const growth = { stubbleUpper: stubble.upper, stubbleLower: stubble.lower, beardUpper: beard.upper, beardLower: beard.lower };
    if (picture === 'colour') {
      const scalp = look.scalp ? bench.scalp(look.scalp, this.kit) : null;
      const all: Values = {
        scalpMap: scalp ?? bench.mixed, mapped: scalp ? 1 : 0,
        skin: bench.mixed, relief: relief.texture, window, rows: -1,
        hairColour: linear(look.hairColour), roots: look.roots, tone: dyedTone(look.tone, look.fantasy), old: look.old, flush: look.flush,
        freckles: look.freckles, ...marks, ...pierced, beardColour: linear(look.beardColour), ...growth, eyeliner: look.eyeliner,
        lipstick: madeUp(look.lipstick), eyeshadow: madeUp(look.eyeshadow), blush: madeUp(look.blush), ...natural,
      };
      this.drawArea(bench, null, part, size, drawn, shown, (values) => {
        spare();
        bench.drawBody(COLOUR_FRAGMENT, size, { ...all, ...values });
      });
    } else {
      this.drawArea(bench, null, part, size, drawn, NO_MARKS, () => {
        spare();
        bench.drawBody(picture === 'normal' ? NORMAL_FRAGMENT : SURFACE_FRAGMENT, size, { relief: relief.texture, window, rows: -1, ...(picture === 'surface' ? { ...growth, ...pierced } : {}) });
      });
    }
    return canvas;
  }

  /** Paints both eyes, or only what shines of itself in them; the canvas is the painter's own, as with `paint`. */
  paintEyes(look: EyeLook, glowing = false): OffscreenCanvas {
    const bench = this.start();
    const canvas = this.sized(bench, EYES_SIZE);
    const [inner, outer] = irisColours(look.eyeColour);
    const [innerRight, outerRight] = irisColours(look.other ?? look.eyeColour);
    const fresh = [0.62, 0.59, 0.56];
    const aged = [0.55, 0.48, 0.38];
    bench.use(FILL_VERTEX, EYES_FRAGMENT, {
      window: SKIN_WINDOWS.body, rows: -1, middles: EYE_MIDDLES, irisSize: IRIS_SIZE,
      innerColour: linear(inner), outerColour: linear(outer), innerRight: linear(innerRight), outerRight: linear(outerRight),
      ...pupilValues(look), glowing: glowing ? 1 : 0,
      white: look.whites ? linear(look.whites) : fresh.map((value, at) => value + (aged[at] - value) * look.old), veins: 0.45 + 0.4 * look.old,
    });
    bench.fill();
    return canvas;
  }

  /** Paints one of the pictures of the teeth, gums and all that is on them; the canvas is the painter's own, as with `paint`. */
  paintTeeth(look: TeethLook, picture: SkinPicture): OffscreenCanvas {
    const bench = this.start();
    const { gl } = bench;
    if (!bench.teeth) {
      const { uvs, on, triangles, tooth, gumLines } = teethToPaint(this.kit);
      bench.teeth = { flat: bench.flat(uvs, on, triangles, tooth), gumLines };
    }
    const { flat, gumLines } = bench.teeth;
    const window = SKIN_WINDOWS.body;
    const whole = (values: Values) => [{ start: 0, count: flat.count, values: { ...teethValues(look, gumLines), seed: look.seed % 97, stains: look.stains, window, ...values } }];
    let relief: WebGLTexture | null = null;
    if (picture === 'normal') {
      relief = bench.texture(gl.RGBA16F, PICTURE_SIZES.normal, false);
      bench.into(relief, PICTURE_SIZES.normal);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      bench.drawFlat(flat, TEETH_RELIEF_FRAGMENT, PICTURE_SIZES.normal, whole({ rows: 1 }));
    }
    const size = PICTURE_SIZES[picture];
    const canvas = this.sized(bench, size);
    const gems = new Float32Array(TEETH.length * 4);
    const toothTint = new Float32Array(TEETH.length * 4);
    TEETH.forEach(({ id }, at) => {
      const { gem, colour } = look.care[id] ?? {};
      if (gem) gems.set([...linear(gem.colour), 1], at * 4);
      if (colour) toothTint.set([...linear(colour), 1], at * 4);
    });
    const gumColour = linear(look.gums);
    bench.use(FILL_VERTEX, SWATCHES_FRAGMENT, { kind: SKIN_PICTURES.indexOf(picture), gumColour, bandColour: linear(look.braces ?? '#808080'), gemColours: gems, window, rows: -1 });
    bench.fill();
    if (picture === 'colour') bench.drawFlat(flat, TEETH_COLOUR_FRAGMENT, size, whole({ rows: -1, enamelColour: linear(look.colour), gumColour, toothTint }));
    else if (relief) bench.drawFlat(flat, TEETH_NORMAL_FRAGMENT, size, whole({ rows: -1, relief }));
    else bench.drawFlat(flat, TEETH_SURFACE_FRAGMENT, size, whole({ rows: -1 }));
    if (relief) gl.deleteTexture(relief);
    return canvas;
  }

  /** Loads a hair style's pictures and grows its fine strands. False if a later call took over meanwhile. */
  async prepareHair(item: KitItem): Promise<boolean> {
    const { texture, strands, alpha } = item.material;
    if (!texture || !strands || !alpha) throw new Error(`${item.label} has no strands to paint.`);
    const ticket = ++this.latestHair;
    const pictures = await Promise.all([texture, strands, alpha].map((name) => this.storedPicture(name)));
    if (ticket !== this.latestHair) return false;
    const bench = this.start();
    if (bench.hair?.id === item.id) return true;
    const { gl } = bench;
    bench.hair ??= { id: '', shade: gl.createTexture()!, across: gl.createTexture()!, cover: gl.createTexture()!, strands: bench.texture(gl.RGBA8, HAIR_SIZE, true) };
    const { hair } = bench;
    [hair.shade, hair.across, hair.cover].forEach((target, at) => {
      gl.bindTexture(gl.TEXTURE_2D, target);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pictures[at]);
      gl.generateMipmap(gl.TEXTURE_2D);
      // A direction and its opposite may lie side by side: read one or the other, never the nothing between them.
      const filter = target === hair.across ? gl.NEAREST : gl.LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, target === hair.across ? gl.NEAREST : gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    });
    const started = bench.texture(gl.RGBA16F, HAIR_SIZE, false);
    bench.into(started, HAIR_SIZE);
    bench.use(FILL_VERTEX, STRANDS_START_FRAGMENT, { across: hair.across, size: HAIR_SIZE, window: SKIN_WINDOWS.body, rows: 1 });
    bench.fill();
    bench.into(hair.strands, HAIR_SIZE);
    bench.use(FILL_VERTEX, STRANDS_FRAGMENT, { across: hair.across, started, size: HAIR_SIZE, window: SKIN_WINDOWS.body, rows: 1 });
    bench.fill();
    gl.deleteTexture(started);
    gl.bindTexture(gl.TEXTURE_2D, hair.strands);
    gl.generateMipmap(gl.TEXTURE_2D);
    hair.id = item.id;
    return true;
  }

  /** Paints one of the pictures of the hair style `prepareHair` was last called with; the canvas is the painter's own, as with `paint`. */
  paintHair(picture: HairPicture, look: HairPainted): OffscreenCanvas {
    const bench = this.start();
    if (!bench.hair) throw new Error('No hair was made ready to paint.');
    const { shade, strands, cover } = bench.hair;
    const canvas = this.sized(bench, HAIR_SIZE);
    bench.use(FILL_VERTEX, HAIR_FRAGMENTS[picture], {
      shade, strands, cover, window: SKIN_WINDOWS.body, rows: -1,
      ...(picture === 'colour' ? { ...hairValues(look), mean: this.kit.hairShadeMean } : {}),
    });
    bench.fill();
    return canvas;
  }

  /** Paints one of the pictures of the tufts every lock of hair wears; the canvas is the painter's own, as with `paint`. */
  paintTufts(picture: HairPicture, look: HairPainted): OffscreenCanvas {
    const bench = this.start();
    const canvas = this.sized(bench, TUFTS_SIZE);
    bench.use(FILL_VERTEX, TUFTS_FRAGMENT, { window: SKIN_WINDOWS.body, rows: -1, ...hairValues(look), tufts: TUFTS, kind: HAIR_PICTURES.indexOf(picture) });
    bench.fill();
    return canvas;
  }

  /** Paints one of the pictures of the hairs beards are made of; the canvas is the painter's own, as with `paint`. */
  paintWhiskers(picture: HairPicture, look: HairPainted): OffscreenCanvas {
    const bench = this.start();
    const canvas = this.sized(bench, TUFTS_SIZE);
    bench.use(FILL_VERTEX, WHISKERS_FRAGMENT, { window: SKIN_WINDOWS.body, rows: -1, ...hairValues(look), tiles: WHISKERS, kind: HAIR_PICTURES.indexOf(picture) });
    bench.fill();
    return canvas;
  }

  /** Paints one of the pictures of what coily hair is made of; the canvas is the painter's own, as with `paint`. */
  paintCoils(picture: HairPicture, look: HairPainted): OffscreenCanvas {
    const bench = this.start();
    const { gl } = bench;
    const canvas = this.sized(bench, COILS_SIZE);
    bench.coils ??= bench.strands();
    // Behind the strands: the hair's own colour in shade, so that no other shows at their edges.
    const [red, green, blue] = picture === 'colour' ? [1, 3, 5].map((at, axis) => (Number.parseInt(look.colour.slice(at, at + 2), 16) / 255) * 0.55 * Math.sqrt(look.grey + (1 - look.grey) * look.among[axis])) : picture === 'normal' ? [0.5, 0.5, 1] : [0, 0, 0];
    gl.clearColor(red, green, blue, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    bench.use(STRANDS_VERTEX, STRANDS_DRAWN_FRAGMENT, { size: COILS_SIZE, ...hairValues(look), kind: HAIR_PICTURES.indexOf(picture) });
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
    gl.bindVertexArray(bench.coils.shape);
    gl.drawElements(gl.TRIANGLES, bench.coils.count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    return canvas;
  }

  /** Loads the stored picture of something worn and cuts its cloth. One of each kind is kept. */
  async prepareCloth(item: KitItem): Promise<void> {
    const { texture } = item.material;
    if (!texture) throw new Error(`${item.label} has no picture to dye.`);
    const stored = await this.storedPicture(texture);
    const bench = this.start();
    const slot = item.slot ?? item.kind;
    const before = bench.garments.get(slot);
    if (before?.id === item.id) return;
    const { gl } = bench;
    if (before) {
      gl.deleteTexture(before.picture);
      gl.deleteVertexArray(before.flat.shape);
    }
    const picture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, stored);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const cut = cutCloth(this.kit, item);
    bench.garments.set(slot, { id: item.id, picture, cut, flat: bench.flat(item.surface.uvs, cut.cloth, cut.triangles) });
  }

  /** Paints the picture of something `prepareCloth` was called with, dyed; the canvas is the painter's own, as with `paint`. */
  paintCloth(item: KitItem, looks: Partial<Record<ClothPart, ClothLook>>): OffscreenCanvas {
    const bench = this.start();
    const garment = bench.garments.get(item.slot ?? item.kind);
    if (garment?.id !== item.id) throw new Error(`${item.label} was not made ready to dye.`);
    const { picture, cut, flat } = garment;
    const canvas = this.sized(bench, CLOTH_SIZE);
    const window = SKIN_WINDOWS.body;
    bench.use(FILL_VERTEX, COPY_FRAGMENT, { picture, share: 1, window, rows: -1 });
    bench.fill();
    const valuesOf = (part: GarmentPart | null): Values => {
      const look = part && looks[part.part];
      if (!part || !look || isUndyed(look)) return { picture, dyed: 0, outlineCount: 0, window, rows: -1 };
      const pattern = part.plainOnly ? 0 : Math.max(0, CLOTH_PATTERNS.findIndex(({ id }) => id === look.pattern));
      return {
        picture, dyed: 1, before: linear(part.colour), ground: linear(look.colour ?? part.colour), second: linear(look.second), pattern, size: look.size,
        printed: part.printed ? 1 : 0, keepsPale: part.keepsPale ? 1 : 0, outline: new Float32Array(part.outline?.flat() ?? []), outlineCount: part.outline?.length ?? 0, window, rows: -1,
      };
    };
    // What is drawn on a piece of another part goes first: nothing is drawn over it.
    const drawn = GARMENTS[item.id]?.parts.filter(({ outline }) => outline) ?? [];
    bench.drawFlat(flat, CLOTH_FRAGMENT, CLOTH_SIZE, [
      ...drawn.map((part) => ({ start: 0, count: flat.count, values: { ...valuesOf(part), outline: new Float32Array(part.outline!.flat()), outlineCount: part.outline!.length } })),
      ...cut.runs.map(({ part, start, count }) => ({ start, count, values: valuesOf(part) })),
    ]);
    return canvas;
  }

  /** Paints one picture of tailored clothes; the canvas is the painter's own, as with `paint`. */
  paintTailored(cloth: TailoredCloth, look: TailoredLook, picture: SkinPicture): OffscreenCanvas {
    const bench = this.start();
    const { gl } = bench;
    const { sewn, side, trims } = cloth;
    const fabric = fabricNamed(look.fabric);
    const number = fabricNumber(look.fabric);
    const worn = trims.slice(0, MOST_TRIMS);
    const every: Values = { window: SKIN_WINDOWS.body, rows: -1, fabric: number, texel: side / CLOTH_SIZE, used: [look.worn, look.dirt, look.washed, look.creased] };
    const { flat, sheets } = bench.lay(cloth, `${look.fabric}/${look.creased}`, {
      ...every, grain: fabric.grain * cloth.weave, relief: fabric.relief * Math.sqrt(cloth.weave), finishes: sewn.finishes, folds: sewn.folds, closings: sewn.closings, heights: sewn.heights, closingColours: sewn.colours, trimCount: worn.length, pleats: cloth.pleats,
      trims: Float32Array.from(worn.flatMap(({ at, half }) => [...at, ...half])),
      trimForms: Float32Array.from(worn.flatMap(({ kind, on, round = 0, turn = 0 }) => [round, TRIMS.indexOf(kind), PIECES.indexOf(on), turn])),
      trimColours: Float32Array.from(worn.flatMap(({ colour, strong }) => [...linear(colour ?? '#808080'), strong ? 1 : 0])),
    });
    const canvas = this.sized(bench, CLOTH_SIZE);
    const spare = picture === 'normal' ? [0.5, 0.5, 1] : picture === 'surface' ? [1, fabric.roughness, 0] : linear(look.colour).map((value) => value ** (1 / 2.2));
    gl.clearColor(spare[0], spare[1], spare[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const pattern = Math.max(0, CLOTH_PATTERNS.findIndex(({ id }) => id === look.pattern));
    const own: Values = {
      colour: { mottled: fabric.mottled, ground: linear(look.colour), second: linear(look.second), pattern, size: look.size, thread: linear(look.thread), dirt: linear(look.dirtColour) },
      normal: {},
      surface: { roughness: fabric.roughness },
    }[picture] as Values;
    bench.drawFlat(flat, TAILORED_PICTURES[picture], CLOTH_SIZE, [{ start: 0, count: flat.count, values: { ...every, ...sheets, ...own } }]);
    return canvas;
  }

  /** The bytes of what was last painted, four to a texel, from the top row down. Call it straight after painting. */
  pixels(): Uint8Array {
    const { gl } = this.start();
    const { width, height } = this.canvas!;
    const upward = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, upward);
    const out = new Uint8Array(upward.length);
    for (let row = 0; row < height; row += 1) out.set(upward.subarray((height - 1 - row) * width * 4, (height - row) * width * 4), row * width * 4);
    return out;
  }

  /** Lets go of the graphics card and the stored skins. */
  dispose(): void {
    this.latest += 1;
    this.latestHair += 1;
    for (const picture of this.stored.values()) void picture.then((bitmap) => bitmap.close(), () => undefined);
    this.stored.clear();
    this.bench?.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.bench = null;
    this.marker = null;
    this.canvas = null;
  }
}
