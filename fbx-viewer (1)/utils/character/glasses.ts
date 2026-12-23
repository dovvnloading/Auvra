import { FINISHES, type FinishId } from './piercings';
import type { Flat2 } from './stones';

/**
 * GLASSES
 *
 * The frames there are, what they and their lenses can be made of, and how a recipe keeps them. eyewear.ts makes them,
 * to fit the face that wears them.
 *
 * Lengths are in decimetres on a head of the usual size. A lens is drawn about its middle: across it towards the temple,
 * and up.
 */

export type FrameId = 'round' | 'square' | 'browline' | 'aviator' | 'cat-eye' | 'narrow' | 'large' | 'wire';

export interface FrameStyle {
  id: FrameId;
  label: string;
  /** The edge of a lens, counterclockwise from beside the temple. */
  lens: readonly Flat2[];
  /** How wide its rim is above, beside the temple and below. */
  rim: readonly [above: number, beside: number, below: number];
  /** How deep it is, front to back, above and below. */
  deep: readonly [above: number, below: number];
  /** Half the way between its rims, and how high its bridge is and stands. */
  gap: number;
  bridge: { at: number; tall: number; arch: number; second?: number };
  /** How high its arms start, how tall they are there and how thick. */
  arm: { at: number; tall: number; thick: number };
  /** How much lower than usual it sits on a face. */
  low?: number;
  /** Small metal studs at its corners. */
  studs?: boolean;
  /** Its pads are on wires, not a part of the frame. */
  pads: boolean;
  /** What it is made of unless something else is chosen. */
  comes: { made: FrameMade; colour: string; dark?: number };
}

/** What a frame is made of: plain or tortoiseshell plastic, or a metal. */
export type FrameMade = 'plastic' | 'tortoise' | FinishId;
export const FRAME_MADE: readonly { id: FrameMade; label: string; hex: string }[] = [
  { id: 'plastic', label: 'Plastic', hex: '#2a2a2e' },
  { id: 'tortoise', label: 'Tortoiseshell', hex: '#8a4f22' },
  ...FINISHES.filter(({ id }) => id !== 'pearl').map(({ id, label, hex }) => ({ id, label, hex })),
];
/** Whether a frame of it can have any colour. */
export const isColoured = (made: FrameMade): boolean => made === 'plastic' || made === 'tortoise';

const round = (reach: number): Flat2[] => Array.from({ length: 12 }, (_, step): Flat2 => [Math.cos((step / 12) * Math.PI * 2) * reach, Math.sin((step / 12) * Math.PI * 2) * reach]);

export const FRAMES: readonly FrameStyle[] = [
  {
    id: 'square', label: 'Square',
    lens: [[0.262, 0.12], [0.245, 0.185], [0.1, 0.2], [-0.08, 0.196], [-0.205, 0.175], [-0.24, 0.105], [-0.222, -0.05], [-0.16, -0.165], [-0.02, -0.196], [0.12, -0.182], [0.205, -0.115], [0.245, 0]],
    rim: [0.05, 0.052, 0.034], deep: [0.04, 0.034], gap: 0.088, bridge: { at: 0.092, tall: 0.074, arch: 0.01 }, arm: { at: 0.135, tall: 0.062, thick: 0.032 },
    studs: true, pads: false, comes: { made: 'plastic', colour: '#17171a' },
  },
  {
    id: 'round', label: 'Round', lens: round(0.222),
    rim: [0.038, 0.038, 0.034], deep: [0.034, 0.03], gap: 0.1, bridge: { at: 0.07, tall: 0.045, arch: 0.03 }, arm: { at: 0.085, tall: 0.045, thick: 0.028 },
    pads: false, comes: { made: 'tortoise', colour: '#8a4f22' },
  },
  {
    id: 'wire', label: 'Round wire', lens: round(0.23),
    rim: [0.012, 0.012, 0.012], deep: [0.018, 0.018], gap: 0.1, bridge: { at: 0.05, tall: 0.013, arch: 0.05 }, arm: { at: 0.085, tall: 0.016, thick: 0.014 },
    pads: true, comes: { made: 'gold', colour: '#17171a' },
  },
  {
    id: 'aviator', label: 'Aviator',
    lens: [[0.285, 0.08], [0.25, 0.17], [0.12, 0.205], [-0.06, 0.205], [-0.2, 0.17], [-0.248, 0.075], [-0.222, -0.07], [-0.13, -0.2], [0, -0.268], [0.125, -0.25], [0.22, -0.155], [0.27, -0.035]],
    rim: [0.013, 0.013, 0.013], deep: [0.018, 0.018], gap: 0.085, bridge: { at: 0.045, tall: 0.014, arch: 0.02, second: 0.185 }, arm: { at: 0.13, tall: 0.02, thick: 0.014 },
    low: 0.03, pads: true, comes: { made: 'gold', colour: '#17171a', dark: 0.6 },
  },
  {
    id: 'browline', label: 'Browline',
    lens: [[0.262, 0.105], [0.245, 0.175], [0.1, 0.19], [-0.08, 0.185], [-0.2, 0.165], [-0.236, 0.09], [-0.212, -0.06], [-0.135, -0.165], [0, -0.198], [0.12, -0.175], [0.2, -0.105], [0.245, 0]],
    rim: [0.064, 0.05, 0.011], deep: [0.042, 0.016], gap: 0.088, bridge: { at: 0.075, tall: 0.016, arch: 0.025 }, arm: { at: 0.14, tall: 0.06, thick: 0.03 },
    studs: true, pads: true, comes: { made: 'tortoise', colour: '#6e3a1b' },
  },
  {
    id: 'cat-eye', label: 'Cat-eye',
    lens: [[0.29, 0.13], [0.312, 0.212], [0.17, 0.196], [-0.04, 0.155], [-0.19, 0.125], [-0.24, 0.06], [-0.218, -0.06], [-0.14, -0.15], [-0.01, -0.176], [0.11, -0.16], [0.2, -0.095], [0.252, 0.01]],
    rim: [0.048, 0.078, 0.028], deep: [0.038, 0.032], gap: 0.088, bridge: { at: 0.06, tall: 0.058, arch: 0.014 }, arm: { at: 0.15, tall: 0.056, thick: 0.03 },
    studs: true, pads: false, comes: { made: 'plastic', colour: '#5c1620' },
  },
  {
    id: 'narrow', label: 'Narrow',
    lens: [[0.262, 0.05], [0.25, 0.115], [0.12, 0.13], [-0.08, 0.128], [-0.225, 0.112], [-0.248, 0.04], [-0.242, -0.06], [-0.205, -0.125], [-0.04, -0.138], [0.12, -0.136], [0.225, -0.118], [0.258, -0.04]],
    rim: [0.022, 0.024, 0.016], deep: [0.026, 0.022], gap: 0.092, bridge: { at: 0.05, tall: 0.022, arch: 0.02 }, arm: { at: 0.07, tall: 0.032, thick: 0.02 },
    pads: true, comes: { made: 'black', colour: '#17171a' },
  },
  {
    id: 'large', label: 'Large',
    lens: [[0.32, 0.12], [0.3, 0.215], [0.13, 0.245], [-0.08, 0.238], [-0.23, 0.205], [-0.268, 0.1], [-0.245, -0.07], [-0.17, -0.215], [-0.01, -0.26], [0.15, -0.25], [0.26, -0.17], [0.31, -0.03]],
    rim: [0.042, 0.048, 0.034], deep: [0.038, 0.034], gap: 0.084, bridge: { at: 0.09, tall: 0.055, arch: 0.012 }, arm: { at: 0.12, tall: 0.07, thick: 0.034 },
    low: 0.03, pads: false, comes: { made: 'plastic', colour: '#17171a', dark: 0.85 },
  },
];
export const frameNamed = (id: string): FrameStyle | undefined => FRAMES.find((frame) => frame.id === id);

export interface Glasses {
  frame: FrameId;
  made: FrameMade;
  /** As #rrggbb, for what can have any colour. */
  colour: string;
  /** How large the frame is for the face: 0 to 1, 0.4 as it comes. */
  size: number;
  /** How far down the nose they sit: 0 to 1. */
  down: number;
  /** The colour of the lenses, as #rrggbb, and how dark they are, 0 clear to 1. */
  lens: string;
  dark: number;
  /** The lenses are clearer lower down. */
  fade: boolean;
  /** The lenses mirror what is before them. */
  mirror: boolean;
}

export const USUAL_SIZE = 0.4;

/** How dark the lenses of a frame are as it comes. */
const usualDark = (id: FrameId): number => frameNamed(id)!.comes.dark ?? 0;

/** A frame as it comes, its lenses as those of the glasses worn before it where something was made of those. */
export const freshGlasses = (id: FrameId, before: Glasses | null = null): Glasses => {
  const { made, colour } = frameNamed(id)!.comes;
  const dark = before && before.dark !== usualDark(before.frame) ? before.dark : usualDark(id);
  return { frame: id, made, colour, size: USUAL_SIZE, down: before?.down ?? 0, lens: before?.lens ?? '#1b1d1c', dark, fade: before?.fade ?? false, mirror: before?.mirror ?? false };
};

const amount = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback);
const colour = (value: unknown, fallback: string): string => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback);

/** Glasses from what was stored, or null for none. */
export const readGlasses = (stored: unknown): Glasses | null => {
  if (!stored || typeof stored !== 'object') return null;
  const source = stored as Partial<Record<keyof Glasses, unknown>>;
  const frame = typeof source.frame === 'string' ? frameNamed(source.frame) : undefined;
  if (!frame) return null;
  const fresh = freshGlasses(frame.id);
  return {
    frame: frame.id, made: FRAME_MADE.find(({ id }) => id === source.made)?.id ?? fresh.made, colour: colour(source.colour, fresh.colour),
    size: amount(source.size, fresh.size), down: amount(source.down, fresh.down),
    lens: colour(source.lens, fresh.lens), dark: amount(source.dark, fresh.dark), fade: source.fade === true, mirror: source.mirror === true,
  };
};

export const sameGlasses = (a: Glasses | null, b: Glasses | null): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
