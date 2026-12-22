import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { BodyShaper } from '../../utils/character/body';
import { fitItem } from '../../utils/character/fit';
import { jewelleryOf, jewelleryPictures, pieceAt } from '../../utils/character/jewellery';
import { CharacterKit } from '../../utils/character/kit';
import { MOST_HOLES, facesOf, holesInSkin, piercedPlace, spotOnBody } from '../../utils/character/piercedSkin';
import { markOpened, tunnelOf } from '../../utils/character/stretchedLobes';
import {
  NO_PIERCINGS, PIERCING_AREAS, PIERCING_SETS, PIERCING_SPOTS, changedPiercings, readPiercings, sizesOf, spotOf, twinOf, usualPiercing, withPiercing,
} from '../../utils/character/piercings';
import { rollRecipe } from '../../utils/character/random';
import { readRecipe, startingRecipe } from '../../utils/character/recipe';
import { clothesOver } from '../../utils/character/worn';

let kit: CharacterKit;
beforeAll(() => {
  const unpacked = gunzipSync(readFileSync(resolve(__dirname, '../../data/character/body.kit')));
  kit = new CharacterKit(unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength) as ArrayBuffer);
});

/** Numbers in no pattern, the same each time. */
const dice = (state: number) => () => {
  state = (state * 16807) % 2147483647;
  return state / 2147483647;
};

describe('the ears', () => {
  it('are made finer without tearing the skin or loosening it from the bones', () => {
    const { corners, triangles } = kit.body;
    const ways = new Set<string>();
    let twice = 0;
    for (let at = 0; at < triangles.length; at += 3) {
      for (let corner = 0; corner < 3; corner += 1) {
        const way = `${corners[triangles[at + corner]]} ${corners[triangles[at + ((corner + 1) % 3)]]}`;
        if (ways.has(way)) twice += 1;
        ways.add(way);
      }
    }
    // Every edge is walked once each way: no holes, and no skin on top of skin.
    expect(twice).toBe(0);
    expect([...ways].filter((way) => !ways.has(way.split(' ').reverse().join(' ')))).toEqual([]);
    for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
      const sum = kit.weightValues[vertex * 4] + kit.weightValues[vertex * 4 + 1] + kit.weightValues[vertex * 4 + 2] + kit.weightValues[vertex * 4 + 3];
      if (sum !== 255) expect(sum, `vertex ${vertex}`).toBe(255);
    }
    expect(kit.basePositions.every(Number.isFinite)).toBe(true);
  });
});

describe('what someone is pierced with', () => {
  it('is read back as it was, without places and jewellery that do not exist', () => {
    const read = readPiercings({
      'lobe-l': { jewel: 'hoop', finish: 'gold', size: 7, thick: 'fat', stone: '#ABCDEF' }, septum: { jewel: 'plug' }, 'elbow-l': { jewel: 'ball' }, navel: null,
    });
    expect(Object.keys(read)).toEqual(['lobe-l', 'septum']);
    expect(read['lobe-l']).toMatchObject({ jewel: 'hoop', finish: 'gold', size: 1, thick: usualPiercing(spotOf('lobe-l')!.site).thick, stone: '#abcdef' });
    // A plug cannot be worn there.
    expect(read.septum.jewel).toBe(spotOf('septum')!.site.jewels[0]);
    expect(readPiercings(JSON.parse(JSON.stringify(read)))).toEqual(read);
    expect(readPiercings(undefined)).toEqual(NO_PIERCINGS);
  });

  it('changes in the picked places alone, and goes where it can be worn', () => {
    const lobes = withPiercing(NO_PIERCINGS, ['lobe-l', 'lobe-r'], { jewel: 'gem' });
    const one = withPiercing(lobes, ['lobe-r'], { jewel: 'cross' });
    expect(changedPiercings(lobes, one)).toEqual(['piercing lobe-r']);
    expect(withPiercing(one, ['tongue'], { jewel: 'tunnel' })).toEqual(one);
    expect(withPiercing(one, ['lobe-l', 'lobe-r'], null)).toEqual({});
  });

  it('has ready-made looks that read back as they are and differ from one another', () => {
    for (const { worn } of PIERCING_SETS) expect(readPiercings(JSON.parse(JSON.stringify(worn)))).toEqual(worn);
    expect(new Set(PIERCING_SETS.map(({ worn }) => JSON.stringify(worn))).size).toBe(PIERCING_SETS.length);
  });

  it('is on one of the parts of the body shown, each place once', () => {
    const shown = PIERCING_AREAS.flatMap(({ spots }) => spots.map(({ id }) => id));
    expect([...shown].sort()).toEqual(PIERCING_SPOTS.map(({ id }) => id).sort());
    for (const { id, site } of PIERCING_SPOTS) expect(twinOf(id) !== null, id).toBe(site.paired);
  });
});

describe('piercings on a body', () => {
  it('are where they are said to be, facing out of the skin', () => {
    for (const spot of PIERCING_SPOTS) {
      const end = spotOnBody(kit, spot, kit.basePositions);
      if (spot.site.region === 'tongue') expect(end).toBeNull();
      else {
        const [x, y, z] = spot.site.place;
        // In decimetres: within 4 mm.
        expect(Math.hypot(end!.at[0] - spot.side * x, end!.at[1] - y, end!.at[2] - z), spot.id).toBeLessThan(0.04);
        expect(Math.hypot(...end!.out), spot.id).toBeCloseTo(1, 4);
      }
    }
  });

  it('can be of every kind in every place that takes it, near the hole and of real triangles', () => {
    for (const spot of PIERCING_SPOTS) {
      const end = spotOnBody(kit, spot, kit.basePositions);
      for (const jewel of spot.site.jewels) {
        const item = jewelleryOf(kit, withPiercing(NO_PIERCINGS, [spot.id], { jewel, size: 1, thick: 1 }), kit.basePositions, null);
        const name = `${jewel} in ${spot.id}`;
        if (jewel === 'empty') {
          expect(item, name).toBeNull();
          continue;
        }
        const places = fitItem(item!, kit.basePositions);
        expect(places.every(Number.isFinite), name).toBe(true);
        expect(Math.max(...item!.surface.triangles), name).toBeLessThan(item!.vertexCount);
        expect(pieceAt(item!, item!.vertexCount - 1), name).toBe(spot.id);
        if (end) for (let vertex = 0; vertex < item!.vertexCount; vertex += 1) if (Math.hypot(places[vertex * 3] - end.at[0], places[vertex * 3 + 1] - end.at[1], places[vertex * 3 + 2] - end.at[2]) > 1) expect.fail(`${name} is far from its hole`);
      }
    }
  });

  it('leave a hole each end, also with nothing in them, and none in a tongue', () => {
    const holes = (id: string, jewel: 'empty' | 'ball' | 'tunnel') => holesInSkin(kit, withPiercing(NO_PIERCINGS, [id], { jewel }), kit.basePositions);
    // In front of the lobe and behind it, eight numbers each.
    expect(holes('lobe-l', 'empty')).toHaveLength(16);
    expect(holes('lobe-l', 'ball')).toHaveLength(16);
    // One bar through both rims of the ear; and the edge of a lobe cut open, with the dark behind it.
    expect(holes('industrial-l', 'ball')).toHaveLength(32);
    expect(holes('lobe-l', 'tunnel')).toHaveLength(16);
    expect(holes('tongue', 'ball')).toHaveLength(0);
    const everywhere = withPiercing(NO_PIERCINGS, PIERCING_SPOTS.map(({ id }) => id), {});
    expect(holesInSkin(kit, everywhere, kit.basePositions).length).toBeLessThanOrEqual(MOST_HOLES * 8);
    expect(jewelleryOf(kit, everywhere, kit.basePositions, null)!.vertexCount).toBeLessThan(65536);
  });

  it('put an industrial bar through both rims of every ready-made ear', () => {
    const people = JSON.parse(readFileSync(resolve(__dirname, '../../data/character/people/people.json')).toString()) as { name: string; recipe: unknown }[];
    const shaper = new BodyShaper(kit);
    const worn = withPiercing(NO_PIERCINGS, ['industrial-l', 'industrial-r'], {});
    for (const { name, recipe } of people) {
      const { macros, details } = readRecipe(kit, recipe);
      shaper.shape(macros, details);
      // In, out into the hollow, in again and out, on each side.
      expect(holesInSkin(kit, worn, shaper.positions), name).toHaveLength(64);
    }
  }, 30000);

  it('open a lobe for a plug or a tunnel, on every ready-made person', () => {
    const people = JSON.parse(readFileSync(resolve(__dirname, '../../data/character/people/people.json')).toString()) as { name: string; recipe: unknown }[];
    const shaper = new BodyShaper(kit);
    const marks = new Uint8Array(kit.bodyVertexCount);
    for (const { name, recipe } of people) {
      const { macros, details } = readRecipe(kit, recipe);
      shaper.shape(macros, details);
      const before = Float32Array.from(shaper.positions);
      for (const size of [0, 1]) {
        const worn = withPiercing(NO_PIERCINGS, ['lobe-l', 'lobe-r'], { jewel: 'tunnel', size });
        expect(shaper.shape(macros, details, worn), name).toBe(true);
        marks.fill(0);
        markOpened(kit, worn, marks);
        for (const id of ['lobe-l', 'lobe-r']) {
          const { at, out, reach, long } = tunnelOf(kit, id, worn, shaper.positions)!;
          // A band a few millimetres thick, facing out of the side of the head.
          expect(long, name).toBeGreaterThan(0.03);
          expect(long, name).toBeLessThan(0.06);
          expect(out[0] * (id === 'lobe-l' ? 1 : -1), name).toBeGreaterThan(0.6);
          // Nothing that is still drawn lies in the way through it.
          let nearest = Infinity;
          for (const face of facesOf(kit)) {
            if (face.every((vertex) => marks[vertex])) continue;
            const off = [0, 1, 2].map((axis) => face.reduce((sum, vertex) => sum + shaper.positions[vertex * 3 + axis] / 3, 0) - at[axis]);
            const high = off[0] * out[0] + off[1] * out[1] + off[2] * out[2];
            if (high > 0.01 || high < 0.002 - long) continue;
            nearest = Math.min(nearest, Math.hypot(...off.map((value, axis) => value - out[axis] * high)));
          }
          expect(nearest, `${name} ${id} ${size}`).toBeGreaterThan(reach * 0.88);
        }
        // Only the ears change.
        let moved = 0;
        for (let at = 0; at < before.length; at += 1) if (shaper.positions[at] !== before[at] && Math.abs(kit.basePositions[at - (at % 3)]) < 0.5) moved += 1;
        expect(moved, name).toBe(0);
      }
      expect(shaper.shape(macros, details), name).toBe(true);
      expect(shaper.positions.every((value, at) => value === before[at]), name).toBe(true);
    }
  }, 60000);

  it('are ringed round the edge of the skin, not through it, on every ready-made person', () => {
    const people = JSON.parse(readFileSync(resolve(__dirname, '../../data/character/people/people.json')).toString()) as { name: string; recipe: unknown }[];
    const shaper = new BodyShaper(kit);
    for (const { name, recipe } of people) {
      const { macros, details } = readRecipe(kit, recipe);
      shaper.shape(macros, details);
      for (const id of ['lobe-l', 'lobe2-l', 'lobe3-l', 'helix-l', 'helix2-l', 'helix3-l', 'conch-l', 'septum', 'labret', 'labret2-l']) {
        const { rim, back } = piercedPlace(kit, id, shaper.positions)!;
        expect(back, `${name} ${id}`).not.toBeNull();
        expect(rim.length, `${name} ${id}`).toBeGreaterThan(4);
      }
    }
  }, 30000);

  it('are wider the thicker what is worn, and drawn together with nothing in them', () => {
    const { site } = spotOf('lobe-l')!;
    const usual = usualPiercing(site);
    const hole = (change: Partial<typeof usual>) => sizesOf(site, { ...usual, ...change }).hole;
    expect(hole({ thick: 1 })).toBeGreaterThan(hole({ thick: 0 }));
    expect(hole({ jewel: 'empty' })).toBeLessThan(hole({ jewel: 'ball' }));
    expect(hole({ jewel: 'tunnel', size: 1 })).toBeGreaterThan(4);
  });

  it('are left out under clothes, which are named', () => {
    const covered = new Uint8Array(kit.vertexCount).fill(1);
    const worn = withPiercing(NO_PIERCINGS, ['navel'], { jewel: 'gem' });
    expect(jewelleryOf(kit, worn, kit.basePositions, covered)).toBeNull();
    const recipe = startingRecipe('male');
    expect(clothesOver(kit, recipe, 'navel')).toEqual(expect.any(String));
    expect(clothesOver(kit, recipe, 'lobe-l')).toBeNull();
  });

  it('have pictures with metal that mirrors and a colour for every stone', () => {
    const { width, height, surface, colour } = jewelleryPictures(withPiercing(NO_PIERCINGS, ['lobe-l'], { jewel: 'gem', stone: '#d3122f' }));
    expect(surface).toHaveLength(width * height * 4);
    // Gold is the first square.
    expect(surface[2]).toBeGreaterThan(200);
    let red = 0;
    for (let at = 0; at < colour.length; at += 4) if (colour[at] > 120 && colour[at + 1] < 80 && colour[at + 2] < 90) red += 1;
    expect(red).toBeGreaterThan(20);
  });
});

describe('piercings in a character', () => {
  it('are none in characters made before there were any, and kept in a recipe', () => {
    const { piercings: _, ...older } = startingRecipe('male');
    expect(readRecipe(kit, older).piercings).toEqual(NO_PIERCINGS);
    const made = { ...startingRecipe('female'), piercings: PIERCING_SETS[0].worn };
    expect(readRecipe(kit, JSON.parse(JSON.stringify(made))).piercings).toEqual(made.piercings);
  });

  it('are made anew by their own dice, which leave the rest of the person as they were', () => {
    const before = startingRecipe('female');
    const rolls = [3, 17, 256, 901].map((seed) => rollRecipe(kit, before, { part: 'piercings', range: 0.5, random: dice(seed) }));
    for (const rolled of rolls) {
      expect({ ...rolled, piercings: before.piercings }).toEqual(before);
      expect(readPiercings(JSON.parse(JSON.stringify(rolled.piercings)))).toEqual(rolled.piercings);
    }
    expect(rolls.some(({ piercings }) => Object.keys(piercings).length > 0)).toBe(true);
  });
});
