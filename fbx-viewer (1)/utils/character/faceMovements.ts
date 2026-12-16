/**
 * The face movements a character's model carries, as blend shapes a game sets by name. The kit keeps
 * them under the names its source data gave them; these are the names the creator shows and saves.
 * Left and right are the character's own.
 */

export type FacePart = 'eyes' | 'brows' | 'nose' | 'mouth' | 'neck';

export interface FaceMovement {
  /** The kit's expression id. */
  id: string;
  name: string;
  part: FacePart;
}

export const FACE_PARTS: readonly { id: FacePart; label: string }[] = [
  { id: 'eyes', label: 'Eyes' },
  { id: 'brows', label: 'Brows' },
  { id: 'nose', label: 'Nose' },
  { id: 'mouth', label: 'Mouth' },
  { id: 'neck', label: 'Neck' },
];

export const FACE_MOVEMENTS: readonly FaceMovement[] = [
  { id: 'eye-left-closure', name: 'Left eye closed', part: 'eyes' },
  { id: 'eye-right-closure', name: 'Right eye closed', part: 'eyes' },
  { id: 'eye-left-opened-up', name: 'Left eye wide', part: 'eyes' },
  { id: 'eye-right-opened-up', name: 'Right eye wide', part: 'eyes' },
  { id: 'eye-left-slit', name: 'Left eye narrowed', part: 'eyes' },
  { id: 'eye-right-slit', name: 'Right eye narrowed', part: 'eyes' },
  { id: 'eyebrows-left-up', name: 'Left brow raised', part: 'brows' },
  { id: 'eyebrows-right-up', name: 'Right brow raised', part: 'brows' },
  { id: 'eyebrows-left-inner-up', name: 'Left inner brow raised', part: 'brows' },
  { id: 'eyebrows-right-inner-up', name: 'Right inner brow raised', part: 'brows' },
  { id: 'eyebrows-left-extern-up', name: 'Left outer brow raised', part: 'brows' },
  { id: 'eyebrows-right-extern-up', name: 'Right outer brow raised', part: 'brows' },
  { id: 'eyebrows-left-down', name: 'Left brow lowered', part: 'brows' },
  { id: 'eyebrows-right-down', name: 'Right brow lowered', part: 'brows' },
  { id: 'nose-compression', name: 'Nose wrinkled', part: 'nose' },
  { id: 'nose-depression', name: 'Nose tip lowered', part: 'nose' },
  { id: 'nose-left-elevation', name: 'Left nostril raised', part: 'nose' },
  { id: 'nose-right-elevation', name: 'Right nostril raised', part: 'nose' },
  { id: 'nose-left-dilatation', name: 'Left nostril flared', part: 'nose' },
  { id: 'nose-right-dilatation', name: 'Right nostril flared', part: 'nose' },
  { id: 'mouth-open', name: 'Jaw open', part: 'mouth' },
  { id: 'mouth-parling', name: 'Lips parted', part: 'mouth' },
  { id: 'mouth-corner-puller', name: 'Smile', part: 'mouth' },
  { id: 'mouth-upward-retraction', name: 'Grin', part: 'mouth' },
  { id: 'mouth-depression', name: 'Mouth corners down', part: 'mouth' },
  { id: 'mouth-depression-retraction', name: 'Lower lip down', part: 'mouth' },
  { id: 'mouth-elevation', name: 'Upper lip raised', part: 'mouth' },
  { id: 'mouth-compression', name: 'Lips pressed', part: 'mouth' },
  { id: 'mouth-retraction', name: 'Lips stretched', part: 'mouth' },
  { id: 'mouth-pursing', name: 'Lips puckered', part: 'mouth' },
  { id: 'mouth-protusion', name: 'Lips pushed out', part: 'mouth' },
  { id: 'mouth-eversion', name: 'Lips turned out', part: 'mouth' },
  { id: 'mouth-part-later', name: 'Mouth pulled down', part: 'mouth' },
  { id: 'neck-platysma', name: 'Neck tensed', part: 'neck' },
];

const NAMES: ReadonlyMap<string, string> = new Map(FACE_MOVEMENTS.map((movement) => [movement.id, movement.name]));

/** The name a face movement is shown and saved under. */
export const faceMovementName = (id: string): string => NAMES.get(id) ?? id;
