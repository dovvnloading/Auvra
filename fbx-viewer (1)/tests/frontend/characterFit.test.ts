import { describe, expect, it } from 'vitest';
import { fitItem } from '../../utils/character/fit';
import type { KitItem } from '../../utils/character/kit';

/**
 * One add-on vertex hung halfway between body vertices 0 (above) and 1 (below), one unit lower, its
 * height measured between those same two vertices: as the teeth are measured between upper and lower teeth.
 */
const hanging = (): KitItem => ({
  id: 'teeth',
  kind: 'teeth',
  label: 'Teeth',
  depth: 0,
  vertexCount: 1,
  anchorVertices: Uint16Array.from([0, 1, 1]),
  anchorWeights: Float32Array.from([0.5, 0.5, 0]),
  anchorOffsets: Float32Array.from([0, -1, 0]),
  scales: [null, { from: 0, to: 1, length: 2 }, null],
  hiddenRuns: null,
  offSkin: null,
  underCloth: null,
  thumbUrl: null,
} as unknown as KitItem);

/** Body vertex places: vertex 0 at `top`, vertex 1 at `bottom`, both on the y axis. */
const body = (top: number, bottom: number): Float32Array => Float32Array.from([0, top, 0, 0, bottom, 0]);

describe('fitting an add-on to the body', () => {
  it('hangs it from its body vertices, its offset scaled as the body is', () => {
    // Halfway between heights 2 and 0 is 1; one unit lower is 0.
    expect(fitItem(hanging(), body(2, 0))[1]).toBeCloseTo(0);
    // Twice as far apart, halfway is 2 and the offset doubles: it hangs two units lower, at 0 again.
    expect(fitItem(hanging(), body(4, 0))[1]).toBeCloseTo(0);
  });

  it('moves it with a face movement without stretching it, when measured on the body at rest', () => {
    const rest = body(2, 0);
    // An open jaw: the lower vertex drops by 2.
    const open = body(2, -2);
    const atRest = fitItem(hanging(), rest)[1];
    const moved = fitItem(hanging(), open, undefined, rest)[1];
    // It follows its anchors (they drop by 1 on average) and keeps its size.
    expect(moved - atRest).toBeCloseTo(-1);
    // Measured on the moved body instead, the open jaw would double its height and push it twice as far.
    expect(fitItem(hanging(), open)[1] - atRest).toBeCloseTo(-2);
  });

  it('moves it in proportion to how far the movement goes, as a saved face shape blends', () => {
    const rest = body(2, 0);
    const atRest = fitItem(hanging(), rest)[1];
    const full = fitItem(hanging(), body(2, -2), undefined, rest)[1] - atRest;
    const half = fitItem(hanging(), body(2, -1), undefined, rest)[1] - atRest;
    expect(half).toBeCloseTo(full / 2);
  });
});

/**
 * A piece of cloth hung 0.1 above the middle of a flat body triangle (vertices 0, 1, 2 at height 0, facing up),
 * kept at least `gap` off it.
 */
const cloth = (gap: number): KitItem => ({
  id: 'shirt',
  kind: 'clothes',
  label: 'Shirt',
  depth: 0,
  vertexCount: 1,
  anchorVertices: Uint16Array.from([3, 3, 3]),
  anchorWeights: Float32Array.from([1, 0, 0]),
  anchorOffsets: Float32Array.from([0, 0.1, 0]),
  scales: [null, null, null],
  hiddenRuns: null,
  offSkin: { vertices: Uint32Array.from([0]), corners: Uint32Array.from([0, 2, 1]), weights: Float32Array.from([1 / 3, 1 / 3, 1 / 3]), gaps: Float32Array.from([gap]) },
  underCloth: null,
  thumbUrl: null,
} as unknown as KitItem);

/** The triangle's corners at height `skin`, flat and facing up (wound 0, 2, 1), and the point the cloth hangs from (vertex 3) at height 0. */
const skin = (height: number): Float32Array => Float32Array.from([0, height, 0, 1, height, 0, 0, height, 1, 1 / 3, 0, 1 / 3]);

describe('keeping cloth off the skin', () => {
  it('leaves the cloth where it hangs while the skin keeps its distance', () => {
    expect(fitItem(cloth(0.05), skin(0))[1]).toBeCloseTo(0.1);
    // The skin rises, but stays more than the least gap under the cloth.
    expect(fitItem(cloth(0.05), skin(0.04))[1]).toBeCloseTo(0.1);
  });

  it('pushes the cloth straight out from the skin when the skin comes closer than it may', () => {
    // A build swells the skin to 0.08 while what the cloth hangs from stays put: the cloth rides 0.05 above it.
    const fitted = fitItem(cloth(0.05), skin(0.08));
    expect(fitted[1]).toBeCloseTo(0.13);
    // Straight out from the skin, not sideways.
    expect(fitted[0]).toBeCloseTo(1 / 3);
    expect(fitted[2]).toBeCloseTo(1 / 3);
    // Skin past the cloth altogether is still covered.
    expect(fitItem(cloth(0.05), skin(0.3))[1]).toBeCloseTo(0.35);
  });

  it('lets cloth that lay inside the skin stay there, unless the skin swells further', () => {
    // Cloth made to sit 0.02 inside the skin (its gap is negative) is left so on the body it was made for...
    expect(fitItem(cloth(-0.02), skin(0.12))[1]).toBeCloseTo(0.1);
    // ...and kept no deeper than that when the skin rises more.
    expect(fitItem(cloth(-0.02), skin(0.2))[1]).toBeCloseTo(0.18);
  });
});

/**
 * A cloth triangle (add-on vertices 0, 1, 2) hung flat 0.1 above three far-apart body vertices (0, 1, 2), with skin
 * vertex 3 under its middle kept at least `gap` beneath it; vertices 5 and 4 make the skin triangle round vertex 3.
 */
const coarseCloth = (gap: number): KitItem => ({
  id: 'coat',
  kind: 'clothes',
  label: 'Coat',
  depth: 0,
  vertexCount: 3,
  anchorVertices: Uint16Array.from([0, 0, 0, 1, 1, 1, 2, 2, 2]),
  anchorWeights: Float32Array.from([1, 0, 0, 1, 0, 0, 1, 0, 0]),
  anchorOffsets: Float32Array.from([0, 0.1, 0, 0, 0.1, 0, 0, 0.1, 0]),
  scales: [null, null, null],
  hiddenRuns: null,
  offSkin: null,
  underCloth: { vertices: Uint32Array.from([3]), skin: Uint32Array.from([5, 4]), corners: Uint32Array.from([0, 1, 2]), weights: Float32Array.from([1 / 3, 1 / 3, 1 / 3]), gaps: Float32Array.from([gap]) },
  thumbUrl: null,
} as unknown as KitItem);

/**
 * Body vertices 0, 1, 2 flat at height 0, and skin vertex 3 under the middle of the cloth at `bulge`, on a patch of
 * skin (with vertices 4 and 5) that faces up, or tilts toward +x by `tilt`.
 */
const bulging = (bulge: number, tilt = 0): Float32Array => Float32Array.from([0, 0, 0, 3, 0, 0, 0, 0, 3, 1, bulge, 1, 1.5, bulge - tilt * 0.5, 1, 1, bulge, 1.5]);

describe('keeping skin under coarse cloth', () => {
  it('leaves the cloth where it hangs while the skin under it keeps its distance', () => {
    const fitted = fitItem(coarseCloth(0.05), bulging(0.04));
    expect([fitted[1], fitted[4], fitted[7]].map((height) => +height.toFixed(6))).toEqual([0.1, 0.1, 0.1]);
  });

  it('lifts the whole cloth triangle when the skin between its corners swells through it', () => {
    // The corners hang from body vertices that stay put, so on their own they would stay at 0.1 with the skin at 0.12 above them.
    const fitted = fitItem(coarseCloth(0.05), bulging(0.12));
    for (const height of [fitted[1], fitted[4], fitted[7]]) expect(height).toBeCloseTo(0.17);
    // Straight out from the skin, which faces up: nothing moves sideways.
    expect([fitted[0], fitted[2], fitted[3], fitted[5], fitted[6], fitted[8]]).toEqual([0, 0, 3, 0, 0, 3]);
  });

  it('lifts it straight out from the skin, whichever way the cloth itself faces', () => {
    // The skin round vertex 3 tilts toward +x (a slope of 1), so it faces up and toward +x alike.
    const fitted = fitItem(coarseCloth(0.05), bulging(0.12, 1));
    const lift = fitted[1] - 0.1;
    expect(lift).toBeGreaterThan(0);
    // Every corner moves as far toward +x as up.
    expect(fitted[0]).toBeCloseTo(lift);
    expect(fitted[3] - 3).toBeCloseTo(lift);
    // And far enough that the place over vertex 3 lies 0.05 out from it along the skin's facing.
    const place = [(fitted[0] + fitted[3] + fitted[6]) / 3, (fitted[1] + fitted[4] + fitted[7]) / 3, (fitted[2] + fitted[5] + fitted[8]) / 3];
    expect(((place[0] - 1) + (place[1] - 0.12)) / Math.SQRT2).toBeCloseTo(0.05);
  });
});
