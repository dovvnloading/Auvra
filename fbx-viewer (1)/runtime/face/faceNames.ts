/**
 * THE NAMES A FACE IS DRIVEN BY
 *
 * Face tracking, animation tools and speech tools move a face by shapes of the same names: 52 for what a face can do, and 15
 * for how a mouth is held for the sounds of speech. The character creator makes every character with them
 * (utils/character/faceShapes.ts), and what moves faces in a game looks for them on any model.
 *
 * Left and right are the character's own.
 */

/** How much there is of each shape, 0 to 1, by name. */
export type FaceMix = Readonly<Record<string, number>>;

export type FacePart = 'eyes' | 'brows' | 'cheeks' | 'jaw' | 'lips' | 'tongue';

export interface FaceShape {
  /** What it is called in the saved model, and by face trackers. */
  name: string;
  label: string;
  part: FacePart;
}

export const FACE_PARTS: readonly { id: FacePart; label: string }[] = [
  { id: 'eyes', label: 'Eyes' },
  { id: 'brows', label: 'Brows' },
  { id: 'cheeks', label: 'Nose and cheeks' },
  { id: 'jaw', label: 'Jaw' },
  { id: 'lips', label: 'Lips' },
  { id: 'tongue', label: 'Tongue' },
];

const pair = (name: string, label: string, part: FacePart): FaceShape[] => [
  { name: `${name}Left`, label: `${label}, left`, part },
  { name: `${name}Right`, label: `${label}, right`, part },
];

/** The 52, by part. */
export const FACE_SHAPES: readonly FaceShape[] = [
  ...pair('eyeBlink', 'Shut', 'eyes'),
  ...pair('eyeWide', 'Wide', 'eyes'),
  ...pair('eyeSquint', 'Narrowed', 'eyes'),
  ...pair('eyeLookUp', 'Looks up', 'eyes'),
  ...pair('eyeLookDown', 'Looks down', 'eyes'),
  ...pair('eyeLookIn', 'Looks inward', 'eyes'),
  ...pair('eyeLookOut', 'Looks outward', 'eyes'),
  { name: 'browInnerUp', label: 'Inner ends raised', part: 'brows' },
  ...pair('browOuterUp', 'Outer end raised', 'brows'),
  ...pair('browDown', 'Lowered', 'brows'),
  ...pair('noseSneer', 'Nose wrinkled', 'cheeks'),
  ...pair('cheekSquint', 'Cheek raised', 'cheeks'),
  { name: 'cheekPuff', label: 'Cheeks puffed', part: 'cheeks' },
  { name: 'jawOpen', label: 'Open', part: 'jaw' },
  { name: 'jawForward', label: 'Pushed forward', part: 'jaw' },
  { name: 'jawLeft', label: 'To the left', part: 'jaw' },
  { name: 'jawRight', label: 'To the right', part: 'jaw' },
  { name: 'mouthClose', label: 'Shut over an open jaw', part: 'lips' },
  { name: 'mouthFunnel', label: 'Funnel', part: 'lips' },
  { name: 'mouthPucker', label: 'Puckered', part: 'lips' },
  { name: 'mouthLeft', label: 'To the left', part: 'lips' },
  { name: 'mouthRight', label: 'To the right', part: 'lips' },
  ...pair('mouthSmile', 'Smile', 'lips'),
  ...pair('mouthFrown', 'Corner down', 'lips'),
  ...pair('mouthDimple', 'Dimple', 'lips'),
  ...pair('mouthStretch', 'Stretched', 'lips'),
  ...pair('mouthPress', 'Pressed', 'lips'),
  ...pair('mouthUpperUp', 'Upper lip raised', 'lips'),
  ...pair('mouthLowerDown', 'Lower lip down', 'lips'),
  { name: 'mouthRollUpper', label: 'Upper lip rolled in', part: 'lips' },
  { name: 'mouthRollLower', label: 'Lower lip rolled in', part: 'lips' },
  { name: 'mouthShrugUpper', label: 'Upper lip pushed up', part: 'lips' },
  { name: 'mouthShrugLower', label: 'Lower lip pushed up', part: 'lips' },
  { name: 'tongueOut', label: 'Put out', part: 'tongue' },
];

const both = (name: string, amount: number): FaceMix => ({ [`${name}Left`]: amount, [`${name}Right`]: amount });

/** The tip of the tongue up behind the teeth: not one of the 52, but speech has it. */
export const TONGUE_UP = 'tongueUp';

export interface SpeechShape { name: string; label: string; moves: FaceMix }

/** How the mouth is held for each kind of sound, by the names speech tools know them. */
export const SPEECH_SHAPES: readonly SpeechShape[] = [
  { name: 'viseme_sil', label: 'Silence', moves: { ...both('mouthPress', 0.04) } },
  { name: 'viseme_PP', label: 'p, b, m', moves: { ...both('mouthPress', 0.35), mouthRollUpper: 0.4, mouthRollLower: 0.45, mouthShrugLower: 0.15 } },
  { name: 'viseme_FF', label: 'f, v', moves: { jawOpen: 0.05, mouthRollLower: 0.75, mouthShrugLower: 0.2, ...both('mouthUpperUp', 0.4) } },
  { name: 'viseme_TH', label: 'th', moves: { jawOpen: 0.13, tongueOut: 0.36, ...both('mouthLowerDown', 0.3), ...both('mouthUpperUp', 0.15) } },
  { name: 'viseme_DD', label: 't, d', moves: { jawOpen: 0.1, [TONGUE_UP]: 0.8, ...both('mouthLowerDown', 0.35), ...both('mouthUpperUp', 0.15), ...both('mouthStretch', 0.1) } },
  { name: 'viseme_kk', label: 'k, g', moves: { jawOpen: 0.17, ...both('mouthLowerDown', 0.2), ...both('mouthUpperUp', 0.12), ...both('mouthStretch', 0.1) } },
  { name: 'viseme_CH', label: 'ch, j, sh', moves: { jawOpen: 0.06, mouthFunnel: 0.6, ...both('mouthLowerDown', 0.3), ...both('mouthUpperUp', 0.2) } },
  { name: 'viseme_SS', label: 's, z', moves: { jawOpen: 0.03, ...both('mouthStretch', 0.4), ...both('mouthLowerDown', 0.45), ...both('mouthUpperUp', 0.25) } },
  { name: 'viseme_nn', label: 'n, l', moves: { jawOpen: 0.12, [TONGUE_UP]: 1, ...both('mouthLowerDown', 0.2), ...both('mouthUpperUp', 0.12) } },
  { name: 'viseme_RR', label: 'r', moves: { jawOpen: 0.09, mouthFunnel: 0.35, mouthPucker: 0.2, ...both('mouthLowerDown', 0.15) } },
  { name: 'viseme_aa', label: 'ah', moves: { jawOpen: 0.42, ...both('mouthLowerDown', 0.2), ...both('mouthUpperUp', 0.3) } },
  { name: 'viseme_E', label: 'eh', moves: { jawOpen: 0.24, ...both('mouthStretch', 0.35), ...both('mouthLowerDown', 0.25), ...both('mouthUpperUp', 0.35) } },
  { name: 'viseme_I', label: 'ee', moves: { jawOpen: 0.12, ...both('mouthStretch', 0.45), ...both('mouthSmile', 0.2), ...both('mouthLowerDown', 0.3), ...both('mouthUpperUp', 0.4) } },
  { name: 'viseme_O', label: 'oh', moves: { jawOpen: 0.32, mouthFunnel: 0.4, mouthPucker: 0.4 } },
  { name: 'viseme_U', label: 'oo', moves: { jawOpen: 0.13, mouthFunnel: 0.25, mouthPucker: 0.75 } },
];

const KNOWN: ReadonlyMap<string, string> = new Map([...FACE_SHAPES, ...SPEECH_SHAPES].map(({ name }) => [name.toLowerCase(), name]));

/** Which of the shapes a morph target is, by its name in a model, or null for none: some write eyeBlink_L for eyeBlinkLeft, or put the mesh's name in front. */
export const faceShapeNamed = (name: string): string | null => {
  const own = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const known = KNOWN.get(own) ?? KNOWN.get(own.replace(/_l$/, 'left').replace(/_r$/, 'right').replaceAll('_', ''));
  if (known) return known;
  // Speech's: aa, v_aa, or A.
  const sound = own.replace(/^(v|vis|viseme)_/, '');
  return KNOWN.get(`viseme_${sound === 'a' ? 'aa' : sound}`) ?? null;
};
