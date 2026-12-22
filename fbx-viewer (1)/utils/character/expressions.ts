/** Whole expressions, each a mix of the face movements a character's model carries (see faceMovements.ts), by kit expression id. */

export type FaceMix = Readonly<Record<string, number>>;

export interface Expression { id: string; label: string; moves: FaceMix }

/** The same movement of both sides of the face. */
const both = (left: string, amount: number): FaceMix => ({ [left]: amount, [left.replace('-left', '-right')]: amount });

export const EXPRESSIONS: readonly Expression[] = [
  { id: 'calm', label: 'Calm', moves: {} },
  { id: 'smile', label: 'Smiling', moves: { 'mouth-corner-puller': 0.8, 'mouth-parling': 0.3, ...both('eye-left-slit', 0.3), ...both('eyebrows-left-inner-up', 0.25) } },
  { id: 'laugh', label: 'Laughing', moves: { 'mouth-corner-puller': 0.8, 'mouth-elevation': 0.5, 'mouth-upward-retraction': 0.2, 'mouth-open': 0.42, ...both('eye-left-slit', 0.5), ...both('eyebrows-left-inner-up', 0.8), ...both('eyebrows-left-up', 0.2) } },
  { id: 'sad', label: 'Sad', moves: { 'mouth-depression': 0.7, ...both('eyebrows-left-inner-up', 0.9), ...both('eye-left-closure', 0.18) } },
  { id: 'angry', label: 'Angry', moves: { ...both('eyebrows-left-down', 1), ...both('eye-left-slit', 0.45), ...both('nose-left-dilatation', 0.6), 'mouth-depression': 0.4, 'mouth-compression': 0.2, 'nose-compression': 0.35 } },
  { id: 'surprised', label: 'Surprised', moves: { ...both('eyebrows-left-inner-up', 1), ...both('eyebrows-left-up', 0.7), ...both('eye-left-opened-up', 0.8), 'mouth-open': 0.5, 'mouth-pursing': 0.3 } },
  { id: 'afraid', label: 'Afraid', moves: { ...both('eyebrows-left-inner-up', 1), ...both('eyebrows-left-up', 0.4), ...both('eye-left-opened-up', 1), 'mouth-retraction': 0.7, 'mouth-open': 0.3, 'mouth-depression': 0.35 } },
  { id: 'disgusted', label: 'Disgusted', moves: { ...both('nose-left-elevation', 0.8), 'nose-compression': 0.8, 'mouth-elevation': 0.6, ...both('eyebrows-left-down', 0.6), ...both('eye-left-slit', 0.5) } },
  { id: 'doubtful', label: 'Doubtful', moves: { 'eyebrows-left-up': 1, 'eyebrows-right-down': 0.7, 'eye-right-slit': 0.4, 'mouth-compression': 0.4, 'mouth-depression': 0.25 } },
  { id: 'shouting', label: 'Shouting', moves: { 'mouth-open': 0.9, 'mouth-elevation': 0.55, ...both('eyebrows-left-down', 0.9), ...both('eye-left-slit', 0.4), 'neck-platysma': 0.25, ...both('nose-left-dilatation', 0.6) } },
  { id: 'wink', label: 'Winking', moves: { 'eye-right-closure': 1, 'mouth-corner-puller': 0.6, 'eyebrows-right-down': 0.35, 'eyebrows-left-extern-up': 0.5 } },
  { id: 'sleepy', label: 'Sleepy', moves: { ...both('eye-left-closure', 0.55), ...both('eyebrows-left-up', 0.3), 'mouth-open': 0.05 } },
];

export const expressionNamed = (id: string): Expression => EXPRESSIONS.find((expression) => expression.id === id) ?? EXPRESSIONS[0];
