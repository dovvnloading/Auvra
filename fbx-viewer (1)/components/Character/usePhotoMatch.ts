import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PLAIN_DYE } from '../../utils/character/hairDye';
import type { CharacterKit } from '../../utils/character/kit';
import { loadFaceFinder } from '../../utils/character/loadKit';
import { colourAt, ownColour, photoColours, toneOf, type PhotoColours, type PhotoPixels } from '../../utils/character/photoColours';
import { findFace, findFrom, type FinderModel, type Greys } from '../../utils/character/photoFinder';
import { PhotoMatcher, type FaceMatch, type Marked, type PhotoCamera, type Smile, type Spot } from '../../utils/character/photoMatch';
import type { PhotoView } from '../../utils/character/photoPoints';
import type { CharacterRecipe } from '../../utils/character/recipe';

/** A photo that was opened: shown from its file, and read from smaller copies of it. */
export interface OpenedPhoto {
  url: string;
  width: number;
  height: number;
  /** Its brightness, for finding the face, and how many of its pixels one of these is. */
  greys: Greys;
  per: number;
  pixels: PhotoPixels;
}

/** The colours that can be taken from a photo. */
export const COLOUR_PARTS = ['skin', 'eyes', 'brows', 'hair'] as const;
export type ColourPart = (typeof COLOUR_PARTS)[number];

/** What a click on the photo does, but for moving marks. */
export type PhotoTask =
  /** Says where a few places are, for all the others to be laid by. */
  | { kind: 'place'; view: PhotoView; spots: readonly Spot[] }
  | { kind: 'colour'; part: ColourPart };

/** The places asked for to lay all the others by, in this order: each a mark, or the middle of some. */
export const ASKED: Record<PhotoView, readonly { of: readonly string[]; ask: string }[]> = {
  front: [
    { of: ['eye-in-r', 'eye-out-r'], ask: 'Click the middle of the eye on the left' },
    { of: ['eye-in-l', 'eye-out-l'], ask: 'Now the middle of the eye on the right' },
    { of: ['lip-over', 'lip-under'], ask: 'Now the middle of the mouth' },
  ],
  side: [
    { of: ['eye-out'], ask: 'Click the outer corner of the eye' },
    { of: ['nose-tip'], ask: 'Now the tip of the nose' },
    { of: ['chin'], ask: 'Now the bottom of the chin' },
  ],
};

type Marks = Record<PhotoView, Marked>;
const NO_MARKS: Marks = { front: {}, side: {} };

/** The longest side of the copies that are looked at. */
const GREYS_LONG = 760;
const PIXELS_LONG = 1400;
/** The farthest places may be from their marks on average, in millimetres on the face, for the marks to be taken for right. */
const FITS_WITHIN = 2.6;
/** A photo smaller than this shows too little of a face. */
const LEAST_SIDE = 96;

const smaller = (picture: ImageBitmap, long: number): ImageData => {
  const by = Math.min(1, long / Math.max(picture.width, picture.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(picture.width * by)), Math.max(1, Math.round(picture.height * by)));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
};

export const openPhoto = async (file: Blob): Promise<OpenedPhoto> => {
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file);
  } catch {
    throw new Error('That file is not a photo that can be read. Use a JPEG, PNG or WebP.');
  }
  try {
    const { width, height } = picture;
    if (Math.min(width, height) < LEAST_SIDE) throw new Error('That photo is too small to see a face on. Use a larger one.');
    const small = smaller(picture, GREYS_LONG);
    const data = new Float32Array(small.width * small.height);
    for (let at = 0; at < data.length; at += 1) data[at] = 0.299 * small.data[at * 4] + 0.587 * small.data[at * 4 + 1] + 0.114 * small.data[at * 4 + 2];
    const colours = smaller(picture, PIXELS_LONG);
    return {
      url: URL.createObjectURL(file),
      width,
      height,
      greys: { width: small.width, height: small.height, data },
      per: width / small.width,
      pixels: { width: colours.width, height: colours.height, data: colours.data, per: width / colours.width },
    };
  } finally {
    picture.close();
  }
};

const scaled = (marked: Marked, by: number): Marked => Object.fromEntries(Object.entries(marked).map(([id, [x, y]]) => [id, [x * by, y * by] as const]));

/** Someone's face on photos, being matched. */
export interface PhotoWork {
  /** The character with the face, colours and age found so far. */
  recipe: CharacterRecipe;
  /** What the face does on the photo. */
  mix: FaceMatch['mix'];
  photos: Record<PhotoView, OpenedPhoto | null>;
  marks: Marks;
  /** Where the character's own places are on the photos: where a mark that was left out would be. */
  own: Marks;
  view: PhotoView;
  camera: PhotoCamera | null;
  smile: Smile;
  uneven: boolean;
  task: PhotoTask | null;
  /** Whether the face is being looked for. */
  finding: boolean;
  /** How far places are from their marks on average, in millimetres on the face. */
  off: number | null;
  /** What to tell about the photo, and whether that is something that went wrong. */
  note: { text: string; bad: boolean } | null;
  colours: Record<ColourPart, { hex: string | null; used: boolean }>;
  canUndo: boolean;
  canRedo: boolean;
  open: (file: Blob, view: PhotoView) => void;
  remove: (view: PhotoView) => void;
  look: (view: PhotoView) => void;
  /** Changes who it is that is matched. */
  setBase: (change: (recipe: CharacterRecipe) => CharacterRecipe) => void;
  setColour: (part: ColourPart, hex: string) => void;
  setSmile: (smile: Smile) => void;
  setUneven: (uneven: boolean) => void;
  /** Begins a drag of a mark, which is one step to undo. */
  hold: () => void;
  move: (id: string, spot: Spot) => void;
  letGo: () => void;
  leaveOut: (id: string) => void;
  putBack: (id: string) => void;
  find: () => void;
  start: (task: PhotoTask | null) => void;
  click: (spot: Spot, reach: number) => void;
  takeColour: (part: ColourPart, used: boolean) => void;
  undo: () => void;
  redo: () => void;
}

/** Matches a character's face to photos while `begun` is the character it began with; null while that is null. */
export const usePhotoMatch = (kit: CharacterKit | null, begun: CharacterRecipe | null): PhotoWork | null => {
  const [base, setBase] = useState<CharacterRecipe | null>(begun);
  const [photos, setPhotos] = useState<Record<PhotoView, OpenedPhoto | null>>({ front: null, side: null });
  const [marks, setMarks] = useState<Marks>(NO_MARKS);
  const [view, setView] = useState<PhotoView>('front');
  const [smile, setSmile] = useState<Smile>('calm');
  const [uneven, setUneven] = useState(false);
  const [task, setTask] = useState<PhotoTask | null>(null);
  const [finding, setFinding] = useState(false);
  const [note, setNote] = useState<PhotoWork['note']>(null);
  const [match, setMatch] = useState<FaceMatch | null>(null);
  const [holding, setHolding] = useState(false);
  const [found, setFound] = useState<PhotoColours | null>(null);
  const [picked, setPicked] = useState<Partial<Record<ColourPart, string>>>({});
  const [unused, setUnused] = useState<ReadonlySet<ColourPart>>(new Set());
  const [past, setPast] = useState<readonly Marks[]>([]);
  const [future, setFuture] = useState<readonly Marks[]>([]);
  const finder = useRef<FinderModel | null>(null);
  /** The photo being looked at, so that what is found on one that was replaced meanwhile is dropped. */
  const latest = useRef(photos);
  latest.current = photos;

  // Each time it begins, it begins afresh.
  useEffect(() => {
    setBase(begun);
    setPhotos({ front: null, side: null });
    setMarks(NO_MARKS);
    setView('front');
    setSmile('calm');
    setUneven(false);
    setTask(null);
    setFinding(false);
    setNote(null);
    setMatch(null);
    setFound(null);
    setPicked({});
    setUnused(new Set());
    setPast([]);
    setFuture([]);
  }, [begun]);
  const { front, side } = photos;
  useEffect(() => (front ? () => URL.revokeObjectURL(front.url) : undefined), [front]);
  useEffect(() => (side ? () => URL.revokeObjectURL(side.url) : undefined), [side]);

  const macros = base?.macros;
  // Of what a match does not set, only these change here.
  const matcher = useMemo(() => (kit && begun && macros ? new PhotoMatcher(kit, { ...begun, macros }) : null), [begun, kit, macros]);

  const matched = useRef<FaceMatch | null>(null);
  useEffect(() => {
    if (!matcher) return;
    const views = (['front', 'side'] as const).filter((one) => photos[one] && Object.keys(marks[one]).length);
    // While a mark is dragged it goes on from the face there was; let go of, it is found anew, so that the way there does not matter.
    const next = views.includes('front') ? matcher.match(views.map((one) => ({ view: one, marked: marks[one] })), smile, uneven, holding ? matched.current : null) : null;
    matched.current = next;
    setMatch(next);
  }, [holding, marks, matcher, photos, smile, uneven]);

  useEffect(() => {
    if (holding) return;
    setFound(photos.front && Object.keys(marks.front).length ? photoColours(photos.front.pixels, marks.front) : null);
  }, [holding, marks.front, photos.front]);

  const hexes = useMemo((): Record<ColourPart, string | null> => ({
    skin: picked.skin ?? found?.skin ?? null,
    eyes: picked.eyes ?? found?.eyes ?? null,
    brows: picked.brows ?? found?.brows ?? null,
    hair: picked.hair ?? found?.hair ?? null,
  }), [found, picked]);

  const recipe = useMemo(() => {
    if (!base) return null;
    let next = base;
    if (match && matcher) {
      const mine = new Set(matcher.sliders.map(({ id }) => id));
      const rest = (values: Record<string, number>) => Object.fromEntries(Object.entries(values).filter(([id]) => !mine.has(id)));
      next = { ...next, details: { ...rest(base.details), ...match.details }, uneven: { ...rest(base.uneven), ...match.uneven } };
    }
    const use = (part: ColourPart): string | null => (unused.has(part) ? null : hexes[part]);
    const [skin, eyes, brows, hair] = COLOUR_PARTS.map(use);
    if (skin) next = { ...next, skinTone: toneOf(skin) };
    if (eyes) next = { ...next, eyeColour: ownColour('eyes', eyes, null) };
    // On a photo dyed and grey hair have a colour like any other.
    if (hair) next = { ...next, hairColour: ownColour('hair', hair, null), dye: PLAIN_DYE, beardColour: null, beardGrey: null };
    if (brows) next = { ...next, browColour: ownColour('brows', brows, hexes.skin) };
    return next;
  }, [base, hexes, match, matcher, unused]);

  const own = useMemo((): Marks => {
    if (!match || !matcher) return NO_MARKS;
    const views = match.cameras.length === 2 ? (['front', 'side'] as const) : (['front'] as const);
    return { ...NO_MARKS, ...Object.fromEntries(views.map((one, at) => [one, matcher.shown(match, one, match.cameras[at])])) };
  }, [match, matcher]);

  const change = useCallback((next: Marks) => {
    setPast((list) => [...list.slice(-60), marks]);
    setFuture([]);
    setMarks(next);
  }, [marks]);

  /** Looks for the face, by itself or from where the eyes and mouth were said to be. */
  const seek = useCallback(async (photo: OpenedPhoto, spots: readonly Spot[] | null, before: Marks) => {
    setFinding(true);
    setNote(null);
    setTask(null);
    try {
      finder.current ??= await loadFaceFinder().catch((error: unknown) => {
        // Where eyes and mouth are is enough to go on with.
        if (spots) return null;
        throw error;
      });
      const model = finder.current;
      const small = spots?.map(([x, y]): Spot => [x / photo.per, y / photo.per]);
      const seen = small
        ? (model ? findFrom(photo.greys, model, [small[0], small[1], small[2]]) : matcher?.laidBy('front', ASKED.front.map(({ of }, at) => ({ of, spot: small[at] })), null) ?? null)
        : model && await findFace(photo.greys, model);
      if (latest.current.front !== photo) return;
      if (!seen) {
        setTask({ kind: 'place', view: 'front', spots: [] });
        setNote({ text: 'No face was found by itself. Show where the eyes and the mouth are.', bad: false });
        return;
      }
      setPast((list) => (Object.keys(before.front).length ? [...list.slice(-60), before] : list));
      setFuture([]);
      setMarks({ ...before, front: scaled(seen, photo.per) });
    } catch (error) {
      if (latest.current.front === photo) setNote({ text: error instanceof Error ? error.message : 'The face could not be looked for.', bad: true });
    } finally {
      if (latest.current.front === photo) setFinding(false);
    }
  }, [matcher]);

  if (!base || !recipe) return null;

  const open = (file: Blob, as: PhotoView) => {
    openPhoto(file).then((photo) => {
      latest.current = { ...latest.current, [as]: photo };
      setPhotos(latest.current);
      setView(as);
      setPast([]);
      setFuture([]);
      setNote(null);
      const cleared = { ...marks, [as]: {} };
      setMarks(cleared);
      if (as === 'front') {
        setPicked({});
        void seek(photo, null, cleared);
      } else setTask({ kind: 'place', view: 'side', spots: [] });
    }, (error: unknown) => setNote({ text: error instanceof Error ? error.message : 'The photo could not be opened.', bad: true }));
  };

  return {
    recipe,
    mix: match?.mix ?? {},
    photos,
    marks,
    own,
    view,
    camera: match?.cameras[view === 'side' ? 1 : 0] ?? null,
    smile,
    uneven,
    task,
    finding,
    off: match?.off ?? null,
    note: note ?? (match && match.off > FITS_WITHIN ? { text: 'Some marks do not fit any face well. See whether they are where their names say.', bad: false } : null),
    colours: Object.fromEntries(COLOUR_PARTS.map((part) => [part, { hex: hexes[part], used: hexes[part] !== null && !unused.has(part) }])) as PhotoWork['colours'],
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    open,
    remove: (as) => {
      setPhotos((before) => ({ ...before, [as]: null }));
      setMarks((before) => ({ ...before, [as]: {} }));
      setPast([]);
      setFuture([]);
      setTask(null);
      setNote(null);
      if (as === 'side') setView('front');
    },
    look: (as) => {
      setView(as);
      setTask(as === 'side' && photos.side && !Object.keys(marks.side).length ? { kind: 'place', view: 'side', spots: [] } : null);
    },
    setBase: (alter) => setBase((before) => before && alter(before)),
    setColour: (part, hex) => setPicked((before) => ({ ...before, [part]: hex })),
    setSmile,
    setUneven,
    hold: () => {
      setHolding(true);
      change(marks);
    },
    move: (id, spot) => setMarks((before) => ({ ...before, [view]: { ...before[view], [id]: spot } })),
    letGo: () => setHolding(false),
    leaveOut: (id) => {
      const { [id]: _gone, ...rest } = marks[view];
      change({ ...marks, [view]: rest });
    },
    putBack: (id) => { if (own[view][id]) change({ ...marks, [view]: { ...marks[view], [id]: own[view][id] } }); },
    find: () => { if (photos.front) void seek(photos.front, null, marks); },
    start: setTask,
    click: (spot, reach) => {
      const photo = photos[view];
      if (!task || !photo) return;
      if (task.kind === 'colour') {
        const hex = colourAt(photo.pixels, spot, reach);
        if (hex) {
          setPicked((before) => ({ ...before, [task.part]: hex }));
          setUnused((before) => new Set([...before].filter((part) => part !== task.part)));
        }
        setTask(null);
        return;
      }
      const spots = [...task.spots, spot];
      if (spots.length < ASKED[task.view].length) {
        setTask({ ...task, spots });
        return;
      }
      setNote(null);
      if (task.view === 'front') void seek(photo, spots, marks);
      else {
        setTask(null);
        const laid = matcher?.laidBy('side', ASKED.side.map(({ of }, at) => ({ of, spot: spots[at] })), match);
        if (laid) change({ ...marks, side: laid });
      }
    },
    takeColour: (part, used) => setUnused((before) => {
      const next = new Set(before);
      if (used) next.delete(part);
      else next.add(part);
      return next;
    }),
    undo: () => {
      const before = past.at(-1);
      if (!before) return;
      setPast(past.slice(0, -1));
      setFuture([...future, marks]);
      setMarks(before);
    },
    redo: () => {
      const after = future.at(-1);
      if (!after) return;
      setFuture(future.slice(0, -1));
      setPast([...past, marks]);
      setMarks(after);
    },
  };
};
