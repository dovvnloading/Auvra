import type { FaceMix } from '../../utils/character/expressions';

/** How the mouth is held to see the teeth in it. */
export type MouthPose = 'smile' | 'teeth' | 'open';

export const MOUTH_POSES: readonly { value: MouthPose; label: string; hint: string; face: FaceMix }[] = [
  { value: 'smile', label: 'Smile', hint: 'As they show in a smile', face: { 'mouth-corner-puller': 0.9, 'mouth-elevation': 0.75, 'mouth-upward-retraction': 0.12, 'mouth-open': 0.1 } },
  { value: 'teeth', label: 'Teeth', hint: 'Both rows, with the lips drawn back', face: { 'mouth-depression-retraction': 0.75, 'mouth-elevation': 0.62, 'mouth-open': 0.2, 'mouth-retraction': 0.3 } },
  { value: 'open', label: 'Wide open', hint: 'As at the dentist, to see the back teeth', face: { 'mouth-open': 0.95, 'mouth-elevation': 0.6, 'mouth-depression-retraction': 0.6 } },
];
