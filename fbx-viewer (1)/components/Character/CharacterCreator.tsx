import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useScene } from '../../context/SceneContext';
import type { LoadedModelData } from '../../types';
import { appConfirm } from '../../utils/appDialogs';
import { buildCharacterModel, buildOfModel, isCharacterModel, recipeOfModel } from '../../utils/character/characterGlb';
import { EXPRESSIONS, type FaceMix } from '../../utils/character/expressions';
import { CharacterFigure } from '../../utils/character/figure';
import type { GrownSetting } from '../../utils/character/grownParts';
import type { CharacterKit, KitSlider } from '../../utils/character/kit';
import { loadCharacterKit, textureUrl } from '../../utils/character/loadKit';
import { USUAL_BUILD, presetOf, sameBuild, type ModelBuild } from '../../utils/character/modelBuild';
import { photoPoints } from '../../utils/character/photoPoints';
import { spotOf, twinOf, type PiercingId } from '../../utils/character/piercings';
import type { Movement } from '../../utils/character/movements';
import { movementOfTake } from '../../utils/character/takes';
import { POSES, type Pose } from '../../utils/character/pose';
import type { RollPart } from '../../utils/character/random';
import { changedSettings, sameRecipe, shapesOn, startingRecipe, withShapesOn, type CharacterRecipe } from '../../utils/character/recipe';
import { BodyPulls } from '../../utils/character/shaping';
import type { ToothId } from '../../utils/character/teeth';
import { editorSession } from '../../utils/editorSession';
import { isEditableTarget, useEditorHistory } from '../../utils/history';
import { download } from '../../texturing/zip';
import { ChevronUpIcon, CrossIcon, DiceIcon, DownloadIcon, EyeIcon, EyeOffIcon, FrameIcon, GridIcon, HairIcon, HandIcon, PersonIcon, RedoIcon, RotateIcon, ShirtIcon, TargetIcon, UndoIcon, UserPlusIcon, WarningIcon } from '../UI/Icons';
import { Button, IconButton, PanelEdge, PanelTitle, Popover, Segmented, Spinner, TextInput, usePanelWidth } from '../UI/kit';
import type { StageLighting } from '../Tools/Retexture/RetextureStage';
import { CharacterSettings, type SettingsPage, type ShapeSide } from './CharacterSettings';
import { CharacterStage, type CharacterView, type CloseUp } from './CharacterStage';
import { DentalSettings } from './DentalSettings';
import { MOUTH_POSES, type MouthPose } from './mouthPoses';
import { PeopleSettings, rollAgain } from './PeopleSettings';
import { PhotoBoard, type PhotoLayout, type PhotoPlace } from './PhotoBoard';
import { PhotoSettings } from './PhotoSettings';
import { PiercingSettings } from './PiercingSettings';
import { MadeBar, PRESET_LABELS, QualitySettings } from './QualitySettings';
import { RoleBar } from './RoleBar';
import { FantasySettings } from './FantasySettings';
import { SculptSettings, useSculptBrush } from './SculptSettings';
import { SkinSettings } from './SkinSettings';
import { StageBoundary } from './StageBoundary';
import { groupOfSliders, partOfSlider } from './sliderWords';
import type { PickHow } from './ToothChart';
import { useMadeModel } from './useMadeModel';
import { usePhotoMatch } from './usePhotoMatch';
import { useSkinWork } from './useSkinWork';
import { useTakes } from './useTakes';

const PAGES: readonly { value: SettingsPage; label: string; hint: string }[] = [
  { value: 'people', label: 'People', hint: 'Ready-made and random people, and blending one into another' },
  { value: 'body', label: 'Body', hint: 'Build, age, height, ancestry and body shape' },
  { value: 'face', label: 'Face', hint: 'Eyes, brows, lashes, make-up, face shape, speech and the movements of the face' },
  { value: 'sculpt', label: 'Sculpt', hint: 'A brush to pull, swell, crease and smooth the face and body by hand' },
  { value: 'skin', label: 'Skin', hint: 'Tattoos, paint, scars, bruises, blood and dirt, and the skin all over' },
  { value: 'teeth', label: 'Dentistry', hint: 'Teeth: colour, crookedness, caps, fillings, stones, braces and missing ones' },
  { value: 'piercings', label: 'Piercings', hint: 'Rings, studs and stones in the ears, face and body, and the holes they leave' },
  { value: 'hair', label: 'Hair', hint: 'Hair style and colour' },
  { value: 'clothes', label: 'Clothes', hint: 'Tops, bottoms and jackets made to fit, shoes, hats and whole outfits' },
  { value: 'fantasy', label: 'Fantasy', hint: 'Elves, orcs, animal folk and others: skin of any colour, scales, eyes, ears, horns and tails' },
];

const VIEWS: readonly { value: CharacterView; label: string; hint: string }[] = [
  { value: 'body', label: 'Body', hint: 'The whole character' },
  { value: 'face', label: 'Face', hint: 'The head, close up' },
  { value: 'mouth', label: 'Mouth', hint: 'The teeth, close up' },
];
const PIERCING_VIEWS: typeof VIEWS = [...VIEWS, { value: 'close', label: 'Close', hint: 'The place being pierced' }];
const SKIN_VIEWS: typeof VIEWS = [VIEWS[0], VIEWS[1], { value: 'close', label: 'Close', hint: 'What is picked on the skin' }];

const LIGHTING_OPTIONS: readonly { value: StageLighting; label: string; hint: string }[] = [
  { value: 'studio', label: 'Studio', hint: 'Three lights, as a product shot' },
  { value: 'daylight', label: 'Daylight', hint: 'One sun and a bright sky' },
  { value: 'flat', label: 'Flat', hint: 'Even light, for judging colour' },
];

/** Each page's view: the face for what is on the head, the mouth for the teeth, close up for piercings, the whole body for the rest. */
const PAGE_VIEW: Record<SettingsPage, CharacterView> = { people: 'face', body: 'body', face: 'face', sculpt: 'face', skin: 'body', teeth: 'mouth', piercings: 'close', hair: 'face', clothes: 'body', fantasy: 'face' };

/** What the dice makes anew on each page; sculpting is all by hand. */
const PAGE_ROLL: Partial<Record<SettingsPage, { part: RollPart; label: string }>> = {
  people: { part: 'person', label: 'Someone new at random' },
  body: { part: 'body', label: 'A new body at random' },
  face: { part: 'face', label: 'A new face at random' },
  skin: { part: 'tattoos', label: 'Other tattoos at random' },
  teeth: { part: 'teeth', label: 'Other teeth at random' },
  piercings: { part: 'piercings', label: 'Other piercings at random' },
  hair: { part: 'hair', label: 'New hair at random' },
  clothes: { part: 'clothes', label: 'New clothes at random' },
  fantasy: { part: 'fantasy', label: 'Other folk at random' },
};

/** Import settings of a made character: its own size, which is in metres. */
const CHARACTER_IMPORT = { normalize: false, targetSize: 2 } as const;

const FILE_ENDING = '.glb';

/** A character's name as typed, fit to be a file's name. */
const cleanName = (name: string): string => name.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 64);

/** A character model's name without its file ending. */
const shownName = (model: LoadedModelData): string => (model.name.toLowerCase().endsWith(FILE_ENDING) ? model.name.slice(0, -FILE_ENDING.length) : model.name);

/** The character being made. */
interface Draft {
  recipe: CharacterRecipe;
  /** How its model is made. */
  build: ModelBuild;
  /** The model it is, or null for a character not in the project yet. */
  modelId: string | null;
  name: string;
  /** As it was last saved or opened, to tell what has changed since; null if it has nothing to go back to. */
  saved: { recipe: CharacterRecipe; build: ModelBuild; name: string } | null;
  /** Which sitting this is: a new one for each character opened or begun, whose changes can be undone. */
  sitting: number;
}

let sittings = 0;
const nextSitting = (): number => {
  sittings += 1;
  return sittings;
};

/** Kept while the tab is closed, so a character half made is there on coming back. */
let keptDraft: Draft | null = null;
let keptPage: SettingsPage = 'people';
let keptByHand = true;
/** Whether a part of the character has been pulled or clicked yet: until then the stage says it can be. */
let handUsed = false;

/** Seen first on the Piercings page. */
const FIRST_PLACE: PiercingId = 'lobe-l';
/** The mouth held open, to work on the tongue in it. */
const TONGUE_SHOWN: FaceMix = { 'mouth-open': 0.85, 'mouth-depression-retraction': 0.35 };
/** What a shape of the face has to be seen with to be seen: a tongue through open lips, lips that meet over an open jaw. */
const SEEN_WITH: Readonly<Record<string, FaceMix>> = { tongueOut: { jawOpen: 0.3 }, mouthClose: { jawOpen: 0.8 } };
const shownShapes = (names: readonly string[], amount: number): FaceMix => Object.fromEntries(names.flatMap((name): [string, number][] => [[name, amount], ...(SEEN_WITH[name] ? Object.entries(SEEN_WITH[name]).map(([other, share]): [string, number] => [other, share * amount]) : [])]));

/** Moves of one setting this close together, in milliseconds, are one change to undo: a slider being dragged. */
const SAME_CHANGE = 700;

const freeName = (models: readonly LoadedModelData[]): string => {
  const taken = new Set(models.map((model) => model.name));
  for (let number = 1; ; number += 1) {
    const name = number === 1 ? 'Character' : `Character ${number}`;
    if (!taken.has(`${name}${FILE_ENDING}`)) return name;
  }
};

const newDraft = (body: 'female' | 'male', models: readonly LoadedModelData[]): Draft => {
  const recipe = startingRecipe(body);
  const name = freeName(models);
  return { recipe, build: USUAL_BUILD, modelId: null, name, saved: { recipe, build: USUAL_BUILD, name }, sitting: nextSitting() };
};

/** Starts a new character from a woman, a man, or someone at random. */
const NewCharacter: React.FC<{ onStart: (body: 'female' | 'male' | 'random') => void }> = ({ onStart }) => {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const start = (body: 'female' | 'male' | 'random') => {
    setOpen(false);
    onStart(body);
  };
  return (
    <>
      <IconButton ref={anchor} label="New character" active={open} onClick={() => setOpen((value) => !value)}><UserPlusIcon size={14} /></IconButton>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} placement="bottom-start" width={200} label="New character">
        <p className="px-3 pb-1.5 pt-2.5 text-2xs text-ink-3">Start from</p>
        <div className="flex flex-col pb-1.5">
          <button type="button" onClick={() => start('female')} className="flex h-8 items-center gap-2 px-3 text-left text-xs text-ink-2 hover:bg-white/5 hover:text-ink"><PersonIcon size={13} /> A woman</button>
          <button type="button" onClick={() => start('male')} className="flex h-8 items-center gap-2 px-3 text-left text-xs text-ink-2 hover:bg-white/5 hover:text-ink"><PersonIcon size={13} /> A man</button>
          <button type="button" onClick={() => start('random')} className="flex h-8 items-center gap-2 px-3 text-left text-xs text-ink-2 hover:bg-white/5 hover:text-ink"><DiceIcon size={13} /> Someone at random</button>
        </div>
      </Popover>
    </>
  );
};

/** The character creator: shape a person, dress them, and add them to the project as a rigged model. */
export const CharacterCreator: React.FC = () => {
  const { models, isLoading, importModelWithOptions, reimportModel, updateModel } = useScene();
  const left = usePanelWidth('character.list', 216, 170, 360);
  const right = usePanelWidth('character.settings', 512, 508, 620);

  const [kit, setKit] = useState<CharacterKit | null>(null);
  const [kitProblem, setKitProblem] = useState<string | null>(null);
  const [kitAttempt, setKitAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setKitProblem(null);
    loadCharacterKit().then(
      (loaded) => { if (live) setKit(loaded); },
      (error: unknown) => { if (live) setKitProblem(error instanceof Error ? error.message : 'The character parts could not be loaded.'); },
    );
    return () => { live = false; };
  }, [kitAttempt]);

  const [draft, setDraft] = useState<Draft>(() => keptDraft ?? newDraft('female', models));
  useEffect(() => { keptDraft = draft; }, [draft]);
  const [page, setPage] = useState<SettingsPage>(keptPage);
  const [view, setView] = useState<CharacterView>(PAGE_VIEW[keptPage]);
  const choosePage = (next: SettingsPage) => {
    keptPage = next;
    setPage(next);
    setView(PAGE_VIEW[next]);
  };

  const [saving, setSaving] = useState(false);
  /** The character as it was when matching its face to a photo began, while that goes on. */
  const [photoFrom, setPhotoFrom] = useState<CharacterRecipe | null>(null);
  const onPhoto = photoFrom !== null;
  const setRecipe = useCallback((recipe: CharacterRecipe) => setDraft((current) => ({ ...current, recipe })), []);
  /** The settings last changed, and when, to tell one drag of a slider from two changes. */
  const lastChange = useRef<{ settings: string; at: number } | null>(null);
  const history = useEditorHistory<CharacterRecipe>({
    value: draft.recipe,
    apply: (recipe) => {
      lastChange.current = null;
      setRecipe(recipe);
    },
    active: !saving && !onPhoto,
    resetKey: draft.sitting,
  });
  const changeRecipe = (recipe: CharacterRecipe, what?: string) => {
    const changed = changedSettings(draft.recipe, recipe);
    if (!changed.length) {
      // The same character, though what it was made from may have moved on.
      if (recipe !== draft.recipe) setRecipe(recipe);
      return;
    }
    const settings = what ?? changed.join();
    const at = performance.now();
    if (lastChange.current?.settings !== settings || at - lastChange.current.at > SAME_CHANGE) history.record();
    lastChange.current = { settings, at };
    setRecipe(recipe);
  };

  const [byHand, setByHand] = useState(keptByHand);
  const toggleByHand = useCallback(() => {
    keptByHand = !keptByHand;
    setByHand(keptByHand);
  }, []);
  const onTeeth = page === 'teeth';
  const onPiercings = page === 'piercings';
  const onSkin = page === 'skin';
  const onSculpt = page === 'sculpt';
  const shaping = byHand && !onTeeth && !onPiercings && !onSkin && !onSculpt;
  const pulls = useMemo(() => (kit && shaping ? new BodyPulls(kit) : null), [kit, shaping]);
  const [handHint, setHandHint] = useState(!handUsed);
  const noteHandUsed = () => {
    handUsed = true;
    setHandHint(false);
  };
  const [side, setSide] = useState<ShapeSide>('both');
  /** The settings group to show, asked for by clicking a part of the body. */
  const [reveal, setReveal] = useState<{ group: string } | null>(null);
  const pickPart = (slider: KitSlider) => {
    noteHandUsed();
    const found = groupOfSliders(slider.group);
    if (!found) return;
    keptPage = found.page;
    setPage(found.page);
    setReveal({ group: found.id });
  };

  const [revealGrown, setRevealGrown] = useState<{ of: GrownSetting } | null>(null);
  const pickGrown = (of: GrownSetting) => {
    noteHandUsed();
    keptPage = 'fantasy';
    setPage('fantasy');
    setRevealGrown({ of });
  };

  // The teeth being worked on, and the one pointed at on the chart or the character.
  const [pickedTeeth, setPickedTeeth] = useState<ReadonlySet<ToothId>>(new Set());
  const [toothOver, setToothOver] = useState<ToothId | null>(null);
  const [mouth, setMouth] = useState<MouthPose>('teeth');
  useEffect(() => { if (!onTeeth) setToothOver(null); }, [onTeeth]);
  const pickTeeth = useCallback((ids: readonly ToothId[], how: PickHow) => setPickedTeeth((before) => {
    if (how === 'only') return new Set(ids);
    const next = new Set(before);
    for (const id of ids) {
      if (how === 'toggle' && before.has(id)) next.delete(id);
      else next.add(id);
    }
    return next;
  }), []);

  // The places being pierced, the one pointed at, and the one the view is on.
  const [pickedPlaces, setPickedPlaces] = useState<ReadonlySet<PiercingId>>(new Set());
  const [placeOver, setPlaceOver] = useState<PiercingId | null>(null);
  const [placeAt, setPlaceAt] = useState<PiercingId>(FIRST_PLACE);
  const [bothSides, setBothSides] = useState(true);
  const [hairAside, setHairAside] = useState(true);
  useEffect(() => { if (!onPiercings) setPlaceOver(null); }, [onPiercings]);
  const pickPlace = (id: PiercingId, how: PickHow) => {
    handUsed = true;
    setHandHint(false);
    const twin = bothSides ? twinOf(id) : null;
    const ids = twin ? [id, twin] : [id];
    const next = new Set(how === 'only' ? [] : pickedPlaces);
    for (const one of ids) {
      if (how === 'toggle' && pickedPlaces.has(id)) next.delete(one);
      else next.add(one);
    }
    setPickedPlaces(next);
    setPlaceAt(id);
    setView('close');
  };
  const lookAt = (id: PiercingId) => {
    setPickedPlaces(new Set());
    setPlaceAt(id);
    setView('close');
  };
  const pickBothSides = (both: boolean) => {
    setBothSides(both);
    if (both) setPickedPlaces(new Set([...pickedPlaces].flatMap((id) => [id, twinOf(id) ?? id])));
    // One side stays: the one the view is on.
    else if (spotOf(placeAt)?.site.paired) setPickedPlaces(new Set([...pickedPlaces].filter((id) => !twinOf(id) || spotOf(id)!.side === spotOf(placeAt)!.side)));
  };

  // The work on the skin, and the mark on it the close view is on.
  const work = useSkinWork(draft.recipe.marks, (marks, what) => changeRecipe({ ...draft.recipe, marks }, what), draft.sitting);
  const [markAt, setMarkAt] = useState<CloseUp | null>(null);
  const [clothesAside, setClothesAside] = useState(false);
  const [hairAsideForSkin, setHairAsideForSkin] = useState(false);
  const lookAtMark = (at: number) => {
    const layer = draft.recipe.marks[at];
    if (!layer) return;
    if (layer.placed) setMarkAt({ place: [...layer.placed.at], span: Math.max(0.14, layer.placed.size / 400) });
    else {
      const places = layer.strokes.flatMap(({ points }) => points);
      const middle = [0, 1, 2].map((axis) => (Math.min(...places.map((place) => place[axis])) + Math.max(...places.map((place) => place[axis]))) / 2);
      const off = (place: readonly number[]) => Math.hypot(place[0] - middle[0], place[1] - middle[1], place[2] - middle[2]);
      const nearest = places.reduce((best, place) => (off(place) < off(best) ? place : best));
      setMarkAt({ place: [nearest[0], nearest[1], nearest[2]], span: Math.max(0.16, Math.max(...places.map(off)) * 0.26) });
    }
    setView('close');
  };
  const [skinUsed, setSkinUsed] = useState(false);

  const [sculptBrush, setSculptBrush] = useSculptBrush();
  const [sculptUsed, setSculptUsed] = useState(false);
  /** Clothes and hair can be hidden for work on the skin, or on what is under it. */
  const canBare = onSkin || onSculpt;

  const roll = (part: RollPart) => {
    if (kit) changeRecipe(rollAgain(kit, draft.recipe, part));
  };
  const rollNow = useRef(roll);
  rollNow.current = roll;

  const [lighting, setLighting] = useState<StageLighting>('studio');
  const [floor, setFloor] = useState(true);
  const [turntable, setTurntable] = useState(false);
  const [frameSignal, setFrameSignal] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  // Matching the face to a photo. Until the face found is used, the character itself stays as it is.
  const photoWork = usePhotoMatch(kit, photoFrom);
  const [photoLayout, setPhotoLayout] = useState<PhotoLayout>('beside');
  const [photoCover, setPhotoCover] = useState(0.5);
  const [photoPlace, setPhotoPlace] = useState<PhotoPlace | null>(null);
  const [photoLinked, setPhotoLinked] = useState(true);
  const freePhoto = useCallback(() => setPhotoLinked(false), []);
  // Another character takes no photo along.
  useEffect(() => { setPhotoFrom(null); }, [draft.sitting]);
  const matchPhoto = () => {
    setTurntable(false);
    setShownMade(null);
    setPhotoLinked(true);
    setPhotoPlace(null);
    setPhotoLayout('beside');
    setPhotoFrom(draft.recipe);
  };
  const shownRecipe = photoWork?.recipe ?? draft.recipe;

  // The character as shown.
  const [figure, setFigure] = useState<CharacterFigure | null>(null);
  const [sewing, setSewing] = useState(false);
  useEffect(() => {
    if (!kit) return undefined;
    const made = new CharacterFigure(kit, textureUrl);
    made.onProblem = (why) => setMessage(`The skin and hair could not be painted. ${why}`);
    made.onTailoring = setSewing;
    setFigure(made);
    return () => {
      made.dispose();
      setSewing(false);
      setFigure(null);
    };
  }, [kit]);
  useEffect(() => {
    figure?.setAside({ hair: (onPiercings && hairAside) || (canBare && hairAsideForSkin), clothes: canBare && clothesAside });
  }, [canBare, clothesAside, figure, hairAside, hairAsideForSkin, onPiercings]);
  const [heightCm, setHeightCm] = useState<number | null>(null);
  useEffect(() => {
    if (!figure) return;
    try {
      figure.update(shownRecipe);
      setHeightCm(Math.round(figure.height() * 100));
    } catch (error) {
      setMessage(`The character could not be shown. ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [figure, shownRecipe]);

  // A face movement shown while the face page is open.
  const [movement, setMovement] = useState<readonly string[]>([]);
  const [movementAmount, setMovementAmount] = useState(1);
  useEffect(() => { if (page !== 'face') setMovement([]); }, [page]);
  const [pose, setPose] = useState(POSES[0]);
  // It keeps moving but for work that needs it to hold still, where it goes back to its pose.
  const [moves, setMoves] = useState<Movement | null>(null);
  const heldStill = onTeeth || onPiercings || onSculpt || (onSkin && work.tab !== 'over');
  const takes = useTakes();
  const { stop: stopTake } = takes;
  useEffect(() => { if (heldStill || page !== 'face') stopTake(); }, [heldStill, page, stopTake]);
  const moving = heldStill ? null : takes.playing ? movementOfTake(takes.playing) : moves;
  const doing = moving ?? pose;
  const act = (next: Pose | Movement) => {
    stopTake();
    if ('at' in next) setMoves(next);
    else {
      setMoves(null);
      setPose(next);
    }
  };
  const [expression, setExpression] = useState(EXPRESSIONS[0]);
  const [lively, setLively] = useState(true);
  // A movement of the face is shown by itself, and the mouth is held open for work on the teeth and the tongue.
  const onTongue = onPiercings && view === 'close' && spotOf(placeAt)?.site.region === 'tongue';
  const photoMix = photoWork?.mix;
  const role = useMemo(() => {
    // Beside a photo it stands still and does what the face on the photo does.
    if (photoMix) return { doing: POSES[0], face: photoMix, lively: false, breathes: false };
    const teethShown = MOUTH_POSES.find(({ value }) => value === mouth)!.face;
    const face: FaceMix = onTeeth ? teethShown : onTongue ? TONGUE_SHOWN : takes.playing ? {} : movement.length ? shownShapes(movement, movementAmount) : expression.moves;
    return { doing, face, lively, breathes: lively && !heldStill };
  }, [doing, expression, heldStill, lively, mouth, movement, movementAmount, onTeeth, onTongue, photoMix, takes.playing]);

  const characters = useMemo(
    () => models.filter((model) => model.category !== 'Animation' && isCharacterModel(model.object)).sort((a, b) => a.name.localeCompare(b.name)),
    [models],
  );
  const model = draft.modelId ? models.find((candidate) => candidate.id === draft.modelId) ?? null : null;

  // A character whose model has left the project (deleted, or another project opened) is a new one again.
  useEffect(() => {
    if (draft.modelId && !model && !isLoading && !saving) setDraft((current) => (current.modelId === draft.modelId ? { ...current, modelId: null, saved: null } : current));
  }, [draft.modelId, isLoading, model, saving]);

  const dirty = !draft.saved || draft.name !== draft.saved.name || !sameRecipe(draft.recipe, draft.saved.recipe) || !sameBuild(draft.build, draft.saved.build);

  const leaveDraft = async (): Promise<boolean> => !dirty || appConfirm(
    draft.modelId ? 'Leave this character without saving?' : 'Leave this new character without adding it?',
    { message: draft.modelId ? 'Its changes since it was saved will be lost.' : 'It is not in the project yet, so it will be lost.', acceptLabel: 'Leave it', danger: true },
  );

  const startNew = async (body: 'female' | 'male' | 'random') => {
    if (!kit || !(await leaveDraft())) return;
    setMessage(null);
    setMovement([]);
    const begun = newDraft(body === 'random' ? 'female' : body, models);
    if (body !== 'random') setDraft(begun);
    else {
      const recipe = rollAgain(kit, begun.recipe, 'person');
      setDraft({ ...begun, recipe, saved: { ...begun.saved!, recipe } });
    }
  };

  const open = async (character: LoadedModelData) => {
    if (character.id === draft.modelId || !kit) return;
    if (!(await leaveDraft())) return;
    const recipe = recipeOfModel(kit, character.object);
    if (!recipe) {
      setMessage(`The settings ${shownName(character)} was made with could not be read.`);
      return;
    }
    setMessage(null);
    setMovement([]);
    const build = buildOfModel(character.object);
    setDraft({ recipe, build, modelId: character.id, name: shownName(character), saved: { recipe, build, name: shownName(character) }, sitting: nextSitting() });
  };

  // A new character's model, once its import has put it in the project.
  const [adopting, setAdopting] = useState<{ fileName: string; before: ReadonlySet<string>; recipe: CharacterRecipe; build: ModelBuild; name: string } | null>(null);
  useEffect(() => {
    if (!adopting) return;
    const added = models.find((candidate) => candidate.name === adopting.fileName && !adopting.before.has(candidate.id));
    if (added) {
      setDraft((current) => ({ ...current, modelId: added.id, saved: { recipe: adopting.recipe, build: adopting.build, name: adopting.name } }));
    }
    setAdopting(null);
  }, [adopting, models]);

  // The model as it will be saved, made to be looked at in the character's place, until something of the character is changed.
  const [shownMade, setShownMade] = useState<CharacterRecipe | null>(null);
  const lookingAtMade = shownMade === draft.recipe;
  // Undoing that change does not bring the model back.
  useEffect(() => { if (!lookingAtMade) setShownMade(null); }, [lookingAtMade]);
  const [madeLines, setMadeLines] = useState(false);
  const { made, making, problem: madeProblem } = useMadeModel(kit, draft.recipe, draft.build, lookingAtMade);
  const [qualityOpen, setQualityOpen] = useState(false);
  const qualityButton = useRef<HTMLButtonElement>(null);
  const [distance, setDistance] = useState(false);
  /** The model's file, the one looked at if it is that. */
  const makeFile = async (characterKit: CharacterKit, withDistance = false): Promise<ArrayBuffer> => (
    made && !withDistance && made.recipe === draft.recipe && sameBuild(made.build, draft.build)
      ? made.glb
      : (await buildCharacterModel(characterKit, draft.recipe, { urlOf: textureUrl, build: draft.build, distance: withDistance })).glb
  );

  const [downloading, setDownloading] = useState(false);
  const downloadModel = async () => {
    if (!kit || downloading || saving) return;
    setDownloading(true);
    setMessage(null);
    try {
      download(new Blob([await makeFile(kit, distance)], { type: 'model/gltf-binary' }), `${cleanName(draft.name) || 'Character'}${FILE_ENDING}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The character could not be made into a file.');
    } finally {
      setDownloading(false);
    }
  };

  const save = async () => {
    if (!kit || saving) return;
    const name = cleanName(draft.name);
    if (!name) {
      setMessage('Give the character a name first.');
      return;
    }
    const fileName = `${name}${FILE_ENDING}`;
    if (models.some((candidate) => candidate.id !== draft.modelId && candidate.name === fileName)) {
      setMessage(`Another model in the project is already called ${name}.`);
      return;
    }
    const lease = editorSession.captureReady();
    if (!lease) {
      setMessage('The project is still opening. Save again in a moment.');
      return;
    }
    // What is saved is the character as it is now, whatever changes while it is being made.
    const { recipe, build, modelId } = draft;
    setSaving(true);
    setMessage(null);
    try {
      const glb = await makeFile(kit);
      if (!editorSession.isSameSession(lease)) throw new Error('Another project was opened while the character was being made, so it was not saved.');
      const file = new File([glb], fileName, { type: 'model/gltf-binary' });
      if (modelId) {
        const saved = await reimportModel(modelId, file, undefined, [], 'Character');
        if (!saved) return;
        // Renamed after its new file is in: the reimport keeps the name the model had.
        if (models.find((candidate) => candidate.id === modelId)?.name !== fileName) await updateModel(modelId, { name: fileName });
        setDraft((current) => (current.modelId === modelId ? { ...current, name, saved: { recipe, build, name } } : current));
      } else {
        const before = new Set(models.map((candidate) => candidate.id));
        await importModelWithOptions(file, CHARACTER_IMPORT, 'Character');
        setAdopting({ fileName, before, recipe, build, name });
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The character could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  // It holds still to be shaped by hand.
  const shapes = byHand && !moving;
  const toggleShaping = () => {
    if (moving) setMoves(null);
    if (!moving || !byHand) toggleByHand();
  };
  const toggleShapingNow = useRef(toggleShaping);
  toggleShapingNow.current = toggleShaping;

  const frame = useCallback(() => setFrameSignal((value) => value + 1), []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (onPhoto || isEditableTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key.toLowerCase() === 'f') frame();
      else if (event.key.toLowerCase() === 't') setTurntable((value) => !value);
      else if (event.key.toLowerCase() === 'h' && page !== 'skin' && page !== 'sculpt') toggleShapingNow.current();
      else if (event.key.toLowerCase() === 'l') setLively((value) => !value);
      else if (event.key.toLowerCase() === 'r' && PAGE_ROLL[page]) rollNow.current(PAGE_ROLL[page].part);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [frame, onPhoto, page]);

  const preset = presetOf(draft.build);
  const closeQuality = useCallback(() => setQualityOpen(false), []);
  const changeBuild = (build: ModelBuild) => setDraft((current) => ({ ...current, build }));
  const status = saving || downloading
    ? 'Making the model'
    : onPhoto ? 'Use the face or cancel to go on'
    : draft.modelId
      ? (dirty ? 'Changes not saved' : 'Saved in the project')
      : 'Not in the project yet';

  return (
    <div className="flex h-full w-full overflow-hidden bg-ground text-ink">
      <aside style={{ width: left.width }} className="flex shrink-0 flex-col bg-panel">
        <PanelTitle actions={<NewCharacter onStart={(body) => void startNew(body)} />}>Characters</PanelTitle>
        <div className="min-h-0 flex-1 overflow-y-auto py-1">
          {!draft.modelId && (
            <div aria-current className="flex h-9 w-full items-center gap-2 bg-accent/15 px-3 text-ink">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-well"><PersonIcon size={13} className="text-ink-3" /></span>
              <span className="min-w-0 flex-1 truncate text-xs">{cleanName(draft.name) || 'New character'}</span>
              <span title="Not in the project yet" className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
            </div>
          )}
          {characters.map((character) => {
            const current = character.id === draft.modelId;
            return (
              <button
                key={character.id}
                type="button"
                aria-current={current || undefined}
                onClick={() => void open(character)}
                className={`flex h-9 w-full items-center gap-2 px-3 text-left transition-colors duration-75 ${current ? 'bg-accent/15 text-ink' : 'text-ink-2 hover:bg-white/5 hover:text-ink'}`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-well">
                  {character.thumbnail ? <img src={character.thumbnail} alt="" draggable={false} className="h-full w-full object-cover" /> : <PersonIcon size={13} className="text-ink-3" />}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs">{shownName(character)}</span>
                {current && dirty && <span title="Changes not saved" className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />}
              </button>
            );
          })}
          {characters.length === 0 && draft.modelId === null && (
            <p className="px-3 py-3 text-2xs leading-4 text-ink-3">Characters you add to the project are listed here, to open and change again.</p>
          )}
        </div>
      </aside>
      <PanelEdge side="left" width={left.width} onResize={left.setWidth} onDone={left.save} min={left.min} max={left.max} label="Resize the characters panel" />

      <main className="flex min-w-0 flex-1 flex-col gap-px">
        <div className="relative min-h-0 flex-1 overflow-hidden">
          {figure ? (
            <StageBoundary>
              <CharacterStage
                figure={figure}
                view={view}
                lighting={lighting}
                floor={floor}
                turntable={turntable}
                frameSignal={frameSignal}
                role={role}
                partName={partOfSlider}
                made={lookingAtMade && made ? { model: made, lines: madeLines } : null}
                hand={pulls && !moving && !lookingAtMade && !photoWork ? {
                  pulls,
                  // With the sides apart, the one that is pulled is shaped, and its settings are shown.
                  details: (pulled) => {
                    if (side === 'both' || !pulled) return draft.recipe.details;
                    setSide(pulled > 0 ? 'left' : 'right');
                    return shapesOn(kit!, draft.recipe, pulled > 0 ? 'left' : 'right');
                  },
                  onStart: () => {
                    noteHandUsed();
                    history.record();
                    lastChange.current = null;
                  },
                  onShape: (details, pulled) => setDraft((current) => ({
                    ...current,
                    recipe: side === 'both' || !pulled ? { ...current.recipe, details } : withShapesOn(kit!, current.recipe, details, pulled > 0 ? 'left' : 'right'),
                  })),
                  onEnd: () => undefined,
                  onPick: pickPart,
                  onGrown: pickGrown,
                } : null}
                teeth={onTeeth && !lookingAtMade ? { over: toothOver, onOver: setToothOver, onPick: (id, add) => pickTeeth([id], add ? 'toggle' : 'only') } : null}
                piercings={onPiercings && !lookingAtMade ? { worn: draft.recipe.piercings, picked: pickedPlaces, over: placeOver, marks: byHand, onOver: setPlaceOver, onPick: (id, add) => pickPlace(id, add ? 'toggle' : 'only') } : null}
                marks={onSkin && work.tab !== 'over' && !lookingAtMade ? {
                  tool: work.tab,
                  brush: work.brush,
                  held: work.held,
                  marks: work.marks,
                  picked: work.picked,
                  onMarks: (marks, picked, what) => {
                    setSkinUsed(true);
                    work.change(marks, picked, what);
                  },
                  onPick: work.pick,
                  onBrush: work.setBrush,
                  onHeld: work.hold,
                } : null}
                sculpt={onSculpt && !lookingAtMade ? {
                  brush: sculptBrush,
                  sculpt: draft.recipe.sculpt,
                  onSculpt: (sculpt) => {
                    setSculptUsed(true);
                    // Each stroke is a step of its own to undo.
                    lastChange.current = null;
                    changeRecipe({ ...draft.recipe, sculpt }, 'sculpt stroke');
                  },
                  onBrush: setSculptBrush,
                } : null}
                closeTo={onSkin && markAt ? markAt : placeAt}
                photo={photoWork && { camera: photoWork.camera, place: photoPlace, linked: photoLinked || photoLayout === 'over', onFree: freePhoto, beside: photoLayout === 'beside' }}
              />
              {lookingAtMade && (
                <MadeBar
                  build={draft.build}
                  onBuild={changeBuild}
                  facts={made?.facts ?? null}
                  making={making}
                  problem={madeProblem}
                  lines={madeLines}
                  onLines={() => setMadeLines((value) => !value)}
                  onClose={() => setShownMade(null)}
                />
              )}
              {photoWork && kit && !lookingAtMade && (
                <PhotoBoard
                  work={photoWork}
                  points={photoPoints(kit, photoWork.view)}
                  layout={photoLayout}
                  onLayout={setPhotoLayout}
                  cover={photoCover}
                  onCover={setPhotoCover}
                  place={photoPlace}
                  onPlace={setPhotoPlace}
                  linked={photoLinked}
                  onLink={() => setPhotoLinked(true)}
                />
              )}
              {!lookingAtMade && !photoWork && <>
              <div role="toolbar" aria-label="Change the character" className="absolute left-2 top-2 flex items-center gap-0.5 rounded bg-ground/80 p-0.5">
                {onPiercings && (
                  <>
                    <IconButton label="Mark the places that can be pierced" shortcut="H" active={byHand} onClick={toggleByHand}><TargetIcon size={14} /></IconButton>
                    <IconButton label="Hide hair and hat while you work here" active={hairAside} onClick={() => setHairAside((value) => !value)}><EyeOffIcon size={14} /></IconButton>
                    <span className="mx-0.5 h-4 w-px bg-line" />
                  </>
                )}
                {canBare && (
                  <>
                    <IconButton label="Hide the clothes while you work here" active={clothesAside} onClick={() => setClothesAside((value) => !value)}><ShirtIcon size={14} /></IconButton>
                    <IconButton label="Hide hair and hat while you work here" active={hairAsideForSkin} onClick={() => setHairAsideForSkin((value) => !value)}><HairIcon size={14} /></IconButton>
                    <span className="mx-0.5 h-4 w-px bg-line" />
                  </>
                )}
                {!onTeeth && !onPiercings && !canBare && (
                  <>
                    <IconButton label="Shape by hand: pull a part of the character, or click it for its settings" shortcut="H" active={shapes} onClick={toggleShaping}><HandIcon size={14} /></IconButton>
                    <span className="mx-0.5 h-4 w-px bg-line" />
                  </>
                )}
                <IconButton label="Undo" shortcut="Ctrl+Z" disabled={!history.canUndo} onClick={history.undo}><UndoIcon size={14} /></IconButton>
                <IconButton label="Redo" shortcut="Ctrl+Y" disabled={!history.canRedo} onClick={history.redo}><RedoIcon size={14} /></IconButton>
              </div>
              {onSkin && work.tab !== 'over' && (work.held !== null || !skinUsed) && (
                <p className="pointer-events-none absolute bottom-12 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-ground/80 px-2.5 py-1 text-2xs text-ink-2">
                  {work.tab === 'paint'
                    ? 'Paint on the skin with the left button. Turn the view with the right one, or drag beside the character.'
                    : work.held ? 'Click on the skin to put it there. Esc lets go of it.' : 'Pick a design, then click where it goes. Drag one to move it, and its corner to turn and size it.'}
                </p>
              )}
              {onSculpt && !sculptUsed && (
                <p className="pointer-events-none absolute bottom-12 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-ground/80 px-2.5 py-1 text-2xs text-ink-2">
                  Sculpt with the left button, also through clothes and hair. Turn the view with the right one. Shift smooths.
                </p>
              )}
              {byHand && !moving && handHint && !onTeeth && !canBare && (
                <p className="pointer-events-none absolute bottom-12 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-ground/80 px-2.5 py-1 text-2xs text-ink-2">
                  {onPiercings ? 'Click a mark on the character to choose where to pierce. Drag to turn the view.' : 'Pull any part of the character to shape it, or click it for its settings. Drag beside it to turn the view.'}
                </p>
              )}
              {sewing && (
                <p role="status" className="pointer-events-none absolute left-2 top-11 flex items-center gap-2 whitespace-nowrap rounded bg-ground/80 px-2.5 py-1.5 text-2xs text-ink-2">
                  <Spinner className="text-accent" />
                  Making the clothes to fit
                </p>
              )}
              <RoleBar
                doing={doing}
                onDoing={(next) => {
                  act(next);
                  // Hardly anything of a pose shows with the view on the face, but for how it talks.
                  if (view !== 'body' && next.id !== 'talking') setView('body');
                }}
                canMove={!heldStill}
                expression={expression}
                onExpression={(next) => {
                  setMovement([]);
                  setExpression(next);
                }}
                mouth={onTeeth ? mouth : null}
                onMouth={setMouth}
                lively={lively}
                onLively={() => setLively((value) => !value)}
              />
              </>}
              <div role="toolbar" aria-label="View" className="absolute right-2 top-2 flex items-center gap-0.5 rounded bg-ground/80 p-0.5">
                {!photoWork && <><Segmented label="Look at" value={view} onChange={setView} options={onPiercings ? PIERCING_VIEWS : onSkin ? SKIN_VIEWS.map((option) => ({ ...option, disabled: option.value === 'close' && !markAt })) : VIEWS} className="!bg-transparent" />
                <span className="mx-0.5 h-4 w-px bg-line" /></>}
                <Segmented label="Lighting" value={lighting} onChange={setLighting} options={LIGHTING_OPTIONS} className="!bg-transparent" />
                {!photoWork && <><span className="mx-0.5 h-4 w-px bg-line" />
                <IconButton label="Floor" active={floor} onClick={() => setFloor((value) => !value)}><GridIcon size={14} /></IconButton>
                <IconButton label="Turntable" shortcut="T" active={turntable} onClick={() => setTurntable((value) => !value)}><RotateIcon size={14} /></IconButton>
                <IconButton label="Frame the character" shortcut="F" onClick={frame}><FrameIcon size={14} /></IconButton></>}
              </div>
            </StageBoundary>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 bg-panel text-ink-3">
              {kitProblem ? (
                <>
                  <WarningIcon size={24} className="text-bad" />
                  <p className="max-w-sm text-center text-xs">{kitProblem}</p>
                  <Button size="sm" onClick={() => setKitAttempt((value) => value + 1)}>Try again</Button>
                </>
              ) : (
                <>
                  <Spinner className="text-accent" />
                  <p className="text-xs">Loading the character parts</p>
                </>
              )}
            </div>
          )}
        </div>

        <div className="shrink-0 bg-panel">
          {message && (
            <div role="alert" className="flex items-start gap-2 border-b border-line bg-bad/10 px-3 py-1.5 text-2xs text-ink">
              <WarningIcon size={13} className="mt-px shrink-0 text-bad" />
              <span className="selectable min-w-0 flex-1">{message}</span>
              <button type="button" aria-label="Dismiss" onClick={() => setMessage(null)} className="text-ink-3 hover:text-ink"><CrossIcon size={13} /></button>
            </div>
          )}
          <div className="flex items-center gap-2 p-2">
            <label htmlFor="character-name" className="shrink-0 pl-1 text-2xs text-ink-3">Name</label>
            <TextInput
              id="character-name"
              value={draft.name}
              maxLength={64}
              onChange={(event) => { const name = event.target.value; setDraft((current) => ({ ...current, name })); }}
              onKeyDown={(event) => { if (event.key === 'Enter') void save(); }}
              className="!h-7 !w-56"
            />
            <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-2xs text-ink-3">
              {(saving || downloading) && <Spinner className="text-accent" />}
              {status}
            </span>
            <Button ref={qualityButton} size="lg" aria-expanded={qualityOpen} disabled={!kit || saving || onPhoto} onClick={() => setQualityOpen((value) => !value)}>
              Quality: {preset ? PRESET_LABELS[preset] : 'My own'}
              <ChevronUpIcon size={11} />
            </Button>
            <Popover anchor={qualityButton} open={qualityOpen} onClose={closeQuality} placement="top-end" width={330} label="Quality of the model">
              <QualitySettings build={draft.build} onChange={changeBuild} distance={distance} onDistance={setDistance} />
              <div className="border-t border-line p-2">
                <Button size="lg" className="w-full justify-center" disabled={lookingAtMade} onClick={() => { setShownMade(draft.recipe); closeQuality(); }} icon={<EyeIcon size={13} />}>
                  {lookingAtMade ? 'Shown on the stage' : 'See it on the stage'}
                </Button>
              </div>
            </Popover>
            <Button size="lg" disabled={!kit || saving || downloading || onPhoto} onClick={() => void downloadModel()} icon={<DownloadIcon size={13} />}>Download</Button>
            <Button variant="primary" size="lg" disabled={!kit || saving || onPhoto || (Boolean(draft.modelId) && !dirty)} onClick={() => void save()}>
              {draft.modelId ? 'Save changes' : 'Add to project'}
            </Button>
          </div>
        </div>
      </main>

      <PanelEdge side="right" width={right.width} onResize={right.setWidth} onDone={right.save} min={right.min} max={right.max} label="Resize the settings panel" />
      <aside style={{ width: right.width }} className="flex shrink-0 flex-col bg-panel">
        {photoWork && kit && (
          <PhotoSettings
            kit={kit}
            work={photoWork}
            onKeep={() => {
              lastChange.current = null;
              changeRecipe(photoWork.recipe, 'photo');
              setView('face');
              setPhotoFrom(null);
            }}
            onLeave={() => setPhotoFrom(null)}
          />
        )}
        {!photoWork && <><div className="flex shrink-0 items-center gap-1 border-b border-line px-2 py-1">
          <Segmented label="Settings" value={page} onChange={choosePage} options={PAGES} className="!grid !h-auto min-w-0 flex-1 grid-cols-5 [&>button]:px-0" />
          <IconButton label={PAGE_ROLL[page]?.label ?? 'Nothing to roll here'} shortcut="R" disabled={!kit || !PAGE_ROLL[page]} onClick={() => PAGE_ROLL[page] && roll(PAGE_ROLL[page].part)}><DiceIcon size={14} /></IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {kit && page === 'people' && (
            <PeopleSettings
              kit={kit}
              recipe={draft.recipe}
              onChange={changeRecipe}
              onPhoto={matchPhoto}
              others={characters.filter((character) => character.id !== draft.modelId).map((character) => ({
                id: character.id,
                name: shownName(character),
                picture: character.thumbnail ?? null,
                recipe: () => recipeOfModel(kit, character.object),
              }))}
            />
          )}
          {kit && page === 'teeth' && (
            <DentalSettings recipe={draft.recipe} onChange={changeRecipe} picked={pickedTeeth} onPick={pickTeeth} over={toothOver} onOver={setToothOver} />
          )}
          {kit && page === 'piercings' && (
            <PiercingSettings
              kit={kit}
              recipe={draft.recipe}
              onChange={changeRecipe}
              picked={pickedPlaces}
              onPick={pickPlace}
              over={placeOver}
              onOver={setPlaceOver}
              at={placeAt}
              onLook={lookAt}
              both={bothSides}
              onBoth={pickBothSides}
            />
          )}
          {kit && page === 'skin' && (
            <SkinSettings kit={kit} recipe={draft.recipe} onChange={changeRecipe} work={work} onLook={lookAtMark} />
          )}
          {kit && page === 'sculpt' && (
            <SculptSettings kit={kit} recipe={draft.recipe} onChange={changeRecipe} brush={sculptBrush} onBrush={setSculptBrush} />
          )}
          {kit && page === 'fantasy' && <FantasySettings recipe={draft.recipe} onChange={changeRecipe} reveal={revealGrown} />}
          {kit && page !== 'people' && page !== 'sculpt' && page !== 'skin' && page !== 'teeth' && page !== 'piercings' && page !== 'fantasy' && (
            <CharacterSettings
              kit={kit}
              recipe={draft.recipe}
              onChange={changeRecipe}
              reveal={reveal}
              page={page}
              side={side}
              onSide={setSide}
              heightCm={heightCm}
              takes={takes}
              movement={movement}
              onMovement={(names) => {
                takes.stop();
                setMovement(names);
              }}
              movementAmount={movementAmount}
              onMovementAmount={setMovementAmount}
              onLookAt={setView}
            />
          )}
        </div></>}
      </aside>
    </div>
  );
};
