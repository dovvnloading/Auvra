import type { ClothFeel } from './drape';

/** What clothes can be made of. */
export type FabricId = 'jersey' | 'rib' | 'fleece' | 'knit' | 'cotton' | 'linen' | 'denim' | 'twill' | 'corduroy' | 'wool' | 'tweed' | 'leather' | 'suede' | 'satin' | 'velvet' | 'nylon';

export interface Fabric {
  id: FabricId;
  label: string;
  /** How far apart its threads, ribs or grains are, in decimetres. */
  grain: number;
  /** How far they stand out, in millimetres. */
  relief: number;
  /** 0 a mirror, 1 chalk. */
  roughness: number;
  /** How much its threads differ from one another in light and dark. */
  mottled: number;
  /** How thick it is, in decimetres. */
  thick: number;
  /** Kilograms a square metre. */
  weight: number;
  feel: ClothFeel;
}

/** In the order the painter numbers them. */
export const FABRICS: readonly Fabric[] = [
  { id: 'jersey', label: 'Jersey', grain: 0.016, relief: 0.12, roughness: 0.88, mottled: 0.1, thick: 0.012, weight: 0.2, feel: { gives: 0.05, bends: 0.75, grips: 0.35 } },
  { id: 'rib', label: 'Ribbed knit', grain: 0.034, relief: 0.4, roughness: 0.9, mottled: 0.08, thick: 0.02, weight: 0.28, feel: { gives: 0.15, bends: 0.7, grips: 0.45 } },
  { id: 'fleece', label: 'Fleece', grain: 0.018, relief: 0.16, roughness: 0.94, mottled: 0.16, thick: 0.03, weight: 0.3, feel: { gives: 0.04, bends: 0.45, grips: 0.45 } },
  { id: 'knit', label: 'Chunky knit', grain: 0.075, relief: 1.1, roughness: 0.93, mottled: 0.14, thick: 0.05, weight: 0.45, feel: { gives: 0.15, bends: 0.5, grips: 0.5 } },
  { id: 'cotton', label: 'Cotton', grain: 0.011, relief: 0.06, roughness: 0.82, mottled: 0.06, thick: 0.008, weight: 0.16, feel: { gives: 0.01, bends: 0.6, grips: 0.3 } },
  { id: 'linen', label: 'Linen', grain: 0.018, relief: 0.16, roughness: 0.86, mottled: 0.26, thick: 0.01, weight: 0.2, feel: { gives: 0.01, bends: 0.5, grips: 0.35 } },
  { id: 'denim', label: 'Denim', grain: 0.0135, relief: 0.16, roughness: 0.84, mottled: 0.32, thick: 0.022, weight: 0.4, feel: { gives: 0.0, bends: 0.25, grips: 0.45 } },
  { id: 'twill', label: 'Twill', grain: 0.016, relief: 0.12, roughness: 0.82, mottled: 0.08, thick: 0.015, weight: 0.28, feel: { gives: 0.0, bends: 0.35, grips: 0.4 } },
  { id: 'corduroy', label: 'Corduroy', grain: 0.045, relief: 0.8, roughness: 0.92, mottled: 0.14, thick: 0.025, weight: 0.36, feel: { gives: 0.0, bends: 0.3, grips: 0.45 } },
  { id: 'wool', label: 'Wool felt', grain: 0.02, relief: 0.18, roughness: 0.95, mottled: 0.2, thick: 0.04, weight: 0.5, feel: { gives: 0.0, bends: 0.2, grips: 0.45 } },
  { id: 'tweed', label: 'Tweed', grain: 0.03, relief: 0.4, roughness: 0.94, mottled: 0.5, thick: 0.035, weight: 0.46, feel: { gives: 0.0, bends: 0.25, grips: 0.45 } },
  { id: 'leather', label: 'Leather', grain: 0.022, relief: 0.24, roughness: 0.42, mottled: 0.12, thick: 0.025, weight: 0.75, feel: { gives: 0.0, bends: 0.15, grips: 0.3 } },
  { id: 'suede', label: 'Suede', grain: 0.02, relief: 0.12, roughness: 0.96, mottled: 0.24, thick: 0.025, weight: 0.65, feel: { gives: 0.0, bends: 0.25, grips: 0.45 } },
  { id: 'satin', label: 'Satin', grain: 0.008, relief: 0.02, roughness: 0.34, mottled: 0.03, thick: 0.006, weight: 0.12, feel: { gives: 0.02, bends: 0.85, grips: 0.1 } },
  { id: 'velvet', label: 'Velvet', grain: 0.02, relief: 0.1, roughness: 0.9, mottled: 0.22, thick: 0.025, weight: 0.32, feel: { gives: 0.02, bends: 0.6, grips: 0.45 } },
  { id: 'nylon', label: 'Nylon', grain: 0.05, relief: 0.05, roughness: 0.46, mottled: 0.03, thick: 0.008, weight: 0.1, feel: { gives: 0.0, bends: 0.55, grips: 0.15 } },
];

export const fabricNamed = (id: FabricId): Fabric => FABRICS.find((fabric) => fabric.id === id)!;
export const fabricNumber = (id: FabricId): number => FABRICS.findIndex((fabric) => fabric.id === id);
