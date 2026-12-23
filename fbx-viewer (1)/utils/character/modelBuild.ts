import { FACE_SHAPES, SPEECH_SHAPES } from '../../runtime/face/faceNames';

/**
 * How a character's model is made: what it costs to draw against how near it can be seen. It is no part of who the
 * character is, so it is kept beside the recipe, and people, dice and blends leave it be.
 */

/** Where it is kept in the model's file, beside the recipe. */
export const BUILD_KEY = 'auvraCharacterBuild';

export type MeshDetail = 'full' | 'high' | 'medium' | 'low';
export const MESH_DETAILS: readonly MeshDetail[] = ['full', 'high', 'medium', 'low'];

/** The largest picture there may be. At the first, every picture is as large as it is painted. */
export const PICTURE_SIZES = [4096, 2048, 1024, 512] as const;
export type PictureSize = (typeof PICTURE_SIZES)[number];

/** Which shapes of the face it can make: all, those of speech and of shutting the eyes, those last and the jaw's, or none. */
export type FaceMoves = 'all' | 'talk' | 'blink' | 'none';
export const FACE_MOVES: readonly FaceMoves[] = ['all', 'talk', 'blink', 'none'];

export interface ModelBuild {
  detail: MeshDetail;
  pictures: PictureSize;
  face: FaceMoves;
  /** Whether it brings its own movements. */
  movements: boolean;
  /** Drawn as skin, hair and the rest, not piece by piece. */
  joined: boolean;
}

export type BuildPreset = 'close' | 'game' | 'crowd';

export const BUILD_PRESETS: Readonly<Record<BuildPreset, ModelBuild>> = {
  close: { detail: 'full', pictures: 4096, face: 'all', movements: true, joined: false },
  game: { detail: 'high', pictures: 2048, face: 'all', movements: true, joined: false },
  crowd: { detail: 'low', pictures: 1024, face: 'blink', movements: true, joined: true },
};

/** As every character was made before there was a choice. */
export const USUAL_BUILD: ModelBuild = BUILD_PRESETS.close;

export const sameBuild = (a: ModelBuild, b: ModelBuild): boolean =>
  a.detail === b.detail && a.pictures === b.pictures && a.face === b.face && a.movements === b.movements && a.joined === b.joined;

/** The preset a build is, or null for one of the designer's own. */
export const presetOf = (build: ModelBuild): BuildPreset | null =>
  (Object.keys(BUILD_PRESETS) as BuildPreset[]).find((id) => sameBuild(BUILD_PRESETS[id], build)) ?? null;

/** A build from a file: whatever in it is not one of the choices is as usual. */
export const readBuild = (stored: unknown): ModelBuild => {
  if (typeof stored !== 'object' || stored === null) return USUAL_BUILD;
  const { detail, pictures, face, movements, joined } = stored as Partial<Record<keyof ModelBuild, unknown>>;
  const oneOf = <T>(choices: readonly T[], value: unknown, usual: T): T => (choices.includes(value as T) ? (value as T) : usual);
  return {
    detail: oneOf(MESH_DETAILS, detail, USUAL_BUILD.detail),
    pictures: oneOf(PICTURE_SIZES, pictures, USUAL_BUILD.pictures),
    face: oneOf(FACE_MOVES, face, USUAL_BUILD.face),
    movements: typeof movements === 'boolean' ? movements : USUAL_BUILD.movements,
    joined: typeof joined === 'boolean' ? joined : USUAL_BUILD.joined,
  };
};

const BLINK: readonly string[] = ['eyeBlinkLeft', 'eyeBlinkRight', 'jawOpen'];

/** The names of the shapes a build has. */
export const shapesOf = ({ face }: Pick<ModelBuild, 'face'>): string[] => {
  const speech = SPEECH_SHAPES.map(({ name }) => name);
  if (face === 'all') return [...FACE_SHAPES.map(({ name }) => name), ...speech];
  return face === 'talk' ? [...BLINK, ...speech] : face === 'blink' ? [...BLINK] : [];
};

/** What a picture is of, for how large it is worth being. */
export type PictureUse = 'skin' | 'cloth' | 'hair' | 'small';
const USE_SHARE: Readonly<Record<PictureUse, number>> = { skin: 1, cloth: 1, hair: 0.5, small: 0.5 };

/** The most a picture of something may measure. One of how rough things are says less than a colour, and is half that. */
export const pictureLimit = ({ pictures }: Pick<ModelBuild, 'pictures'>, use: PictureUse, plain = false): number =>
  (pictures === PICTURE_SIZES[0] ? Infinity : Math.max(64, pictures * USE_SHARE[use] * (plain ? 0.5 : 1)));

/** What a mesh is of, for how far it can be brought down. */
export type MeshUse = 'face' | 'body' | 'eyes' | 'mouth' | 'fine' | 'sheets' | 'coils' | 'locks' | 'fur' | 'cloth' | 'shoes' | 'hard';

/** The share of a mesh's triangles each detail leaves, and the most there may be. */
const LEFT: Readonly<Record<MeshUse, Readonly<Record<Exclude<MeshDetail, 'full'>, readonly [share: number, most: number]>>>> = {
  face: { high: [0.5, Infinity], medium: [0.25, Infinity], low: [0.1, Infinity] },
  body: { high: [0.5, Infinity], medium: [0.25, Infinity], low: [0.1, Infinity] },
  eyes: { high: [0.5, Infinity], medium: [0.25, Infinity], low: [0.12, Infinity] },
  // There are very many of them, for what dentistry does to them seen from right in front.
  mouth: { high: [0.25, 8000], medium: [0.09, 3000], low: [0.03, 1000] },
  fine: { high: [1, Infinity], medium: [0.6, Infinity], low: [0.4, Infinity] },
  sheets: { high: [0.5, 14000], medium: [0.3, 5000], low: [0.18, 2200] },
  coils: { high: [0.6, 14000], medium: [0.4, 7000], low: [0.24, 3200] },
  locks: { high: [0.6, 7000], medium: [0.3, 3000], low: [0.1, 800] },
  // Unlike hair's locks, fur and beards have nothing under them.
  fur: { high: [0.6, 7000], medium: [0.4, 4000], low: [0.25, 2400] },
  // It is most of what is seen of someone dressed, and there are few enough of them.
  cloth: { high: [0.6, 10000], medium: [0.45, 4000], low: [0.26, 1400] },
  shoes: { high: [0.5, 3000], medium: [0.25, 900], low: [0.12, 400] },
  hard: { high: [0.5, 3000], medium: [0.25, 1200], low: [0.1, 400] },
};

/** Fewer than this is a mesh light enough as it is: hair's sheets lose their hairline sooner than others their shape. */
const LIGHT_ENOUGH = 60;
const LIGHT_SHEETS = 600;

/** How far hair's sheets are lifted off the head (decimetres), whose skin would come through them where both have lost points. */
export const SHEETS_LIFTED: Readonly<Record<MeshDetail, number>> = { full: 0, high: 0, medium: 0.012, low: 0.03 };

/** How far cloth is drawn in where other cloth lies over it (decimetres), as each has lost points of its own. */
export const UNDER_DRAWN_IN: Readonly<Record<MeshDetail, number>> = { full: 0, high: 0, medium: 0.05, low: 0.09 };

/** How many of a mesh's `triangles` a detail leaves. */
export const trianglesLeft = (detail: MeshDetail, use: MeshUse, triangles: number): number => {
  const least = use === 'sheets' ? LIGHT_SHEETS : LIGHT_ENOUGH;
  if (detail === 'full' || triangles <= least) return triangles;
  const [share, most] = LEFT[use][detail];
  return Math.max(least, Math.round(Math.min(triangles * share, most)));
};

/** What a model came to. */
export interface ModelFacts {
  triangles: number;
  /** How many things are drawn. */
  pieces: number;
  pictures: number;
  /** How many texels its widest picture is across. */
  widest: number;
  shapes: number;
  movements: number;
  bytes: number;
}
