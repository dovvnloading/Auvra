import { HAIR_LIGHT, SKIN_LIGHT } from "../../runtime/materials/shadingModel";

/**
 * SKIN AND HAIR, FOR THIS RENDERER
 *
 * The WGSL twin of runtime/materials/shadingModel.ts, which says what the two are and holds the numbers.
 *
 * A surface says which it is by its `shading`. The surface buffer has no channel to spare for it, but neither skin nor
 * hair is ever metal, so it goes where metalness does, below zero, and whoever reads the metalness of a pixel does it
 * with `surfaceMetalness`. What the surface buffer cannot carry the lighting does without: skin has one normal for
 * every colour, and hair no second highlight, as the way its strands lie is only in the surface's own normal.
 */

const number = (value: number): string => (Number.isInteger(value) ? value.toFixed(1) : String(value));
const three = (values: readonly number[]): string => `vec3f(${values.map(number).join(", ")})`;

/** For what draws surfaces: into the surface buffer or straight to the picture. */
export const SURFACE_SHADING_WGSL = /* wgsl */ `
const SHADING_SKIN = 1.0;
const SHADING_HAIR = 2.0;

// What goes in the surface buffer for metalness.
fn packMetalness(metalness: f32, shading: f32) -> f32 { return select(metalness, -shading, shading > 0.5); }

// The inside of a sheet of hair, turned to where the outside of it faces as far as an eye can see that.
fn hairInside(normal: vec3f, viewDirection: vec3f) -> vec3f {
  return normalize(viewDirection * (${number(HAIR_LIGHT.insideTurn)} + dot(normal, viewDirection)) - normal);
}
`;

/** For what lights them. */
export const LIGHT_SHADING_WGSL = /* wgsl */ `
// What was meant by what the surface buffer holds for metalness.
fn surfaceMetalness(packed: f32) -> f32 { return max(packed, 0.0); }
fn surfaceShading(packed: f32) -> f32 { return round(max(-packed, 0.0)); }

// How far past facing away from a light a surface still takes some of it; the light behind hair always comes through.
fn shadingReach(shading: f32) -> f32 {
  if (shading > 1.5) { return 1.0; }
  if (shading > 0.5) { return ${number(Math.max(...SKIN_LIGHT.spread))}; }
  return 0.0;
}

// The light skin and hair scatter of what falls on them, by colour: what stands in for the plain cosine.
fn shadingTaken(shading: f32, facing: f32, viewDirection: vec3f, toLight: vec3f) -> vec3f {
  let spread = select(${three(SKIN_LIGHT.spread)}, vec3f(${number(HAIR_LIGHT.spread)}), shading > 1.5);
  let taken = pow(saturate((vec3f(facing) + spread) / (1.0 + spread)), 1.0 + spread);
  if (shading < 1.5) { return taken; }
  return taken + ${number(HAIR_LIGHT.through)} * pow(saturate(-dot(viewDirection, toLight)), ${number(HAIR_LIGHT.throughPower)});
}

// How much of a light reaches a place, for how closed in it is.
fn shadingReached(shading: f32, occlusion: f32) -> f32 {
  if (shading > 1.5) { return 1.0; }
  return smoothstep(${number(SKIN_LIGHT.pocket[0])}, ${number(SKIN_LIGHT.pocket[1])}, occlusion);
}

fn shadingCrease(shading: f32, occlusion: f32) -> vec3f {
  if (shading > 0.5 && shading < 1.5) { return pow(vec3f(max(occlusion, 1e-4)), ${three(SKIN_LIGHT.crease)}); }
  return vec3f(occlusion);
}
`;
