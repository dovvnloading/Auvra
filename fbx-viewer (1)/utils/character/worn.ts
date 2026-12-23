import { beadsIn } from './beadwork';
import { dentureOf } from './dentistry';
import { coveredBodyVertices } from './fit';
import { gearOn } from './gear';
import { takesBeads } from './hairBeads';
import { hairOf } from './hairLength';
import { laidOver } from './hairOver';
import { jewelleryOf } from './jewellery';
import type { CharacterKit, KitItem } from './kit';
import { spotOnBody } from './piercedSkin';
import { spotOf, type PiercingId } from './piercings';
import { hairOffEars } from './pointedEars';
import { wornItemIds, type CharacterRecipe } from './recipe';
import { TAILORED_SLOTS, tailoredNamed } from './tailor/garments';
import type { TailorsWork } from './tailor/shop';
import { isOver } from './tailor/tailor';
import { overHair, underHat } from './underHat';

/** The add-ons a character wears, with teeth of its own, what was made to measure for it, what is in its hair, its glasses and buckle and what it is pierced with, on a body whose kit vertices are at `positions`. */
export const wornItems = (kit: CharacterKit, recipe: CharacterRecipe, positions: Float32Array, work: TailorsWork | null = null): KitItem[] => {
  const items = wornItemIds(recipe)
    .map((id) => kit.item(id))
    .filter((item): item is KitItem => Boolean(item))
    .map((item) => (item.kind === 'teeth' ? dentureOf(kit, recipe.teeth).item : item.kind === 'hair' ? hairOf(kit, item, recipe.hairLength) : item));
  if (work) {
    // The kit's own clothes lie closer under what was made to go over them.
    items.forEach((item, at) => { items[at] = work.under.find(({ id }) => id === item.id) ?? item; });
    items.push(...work.made.filter(({ tailored }) => tailored && recipe.clothes[tailored.slot]));
  }
  const at = items.findIndex(({ kind }) => kind === 'hair');
  if (at >= 0) {
    items[at] = laidOver(kit, recipe.fantasy.ears.long > 0 ? hairOffEars(kit, items[at]) : items[at], items, positions);
    const hat = items.findIndex(({ slot }) => slot === 'hat');
    if (hat >= 0) {
      items[hat] = overHair(kit, items[hat]);
      items[at] = underHat(kit, items[at], items[hat]);
    }
  }
  const hair = items[at];
  const beads = hair?.grown && takesBeads(hair.id) ? beadsIn(kit, hair, recipe.hairBeads) : null;
  if (beads) items.push(beads);
  items.push(...gearOn(kit, recipe, positions, items));
  if (!Object.keys(recipe.piercings).length) return items;
  const covering = items.filter((item) => item.hiddenRuns);
  const jewellery = jewelleryOf(kit, recipe.piercings, positions, covering.length ? coveredBodyVertices(kit, covering) : null);
  return jewellery ? [...items, jewellery] : items;
};

/** The name of the clothes that hide a place that can be pierced, or null if it shows. */
export const clothesOver = (kit: CharacterKit, recipe: CharacterRecipe, id: PiercingId): string | null => {
  const spot = spotOf(id);
  const skin = spot && spotOnBody(kit, spot, kit.basePositions);
  if (!skin) return null;
  const over = wornItemIds(recipe).map((item) => kit.item(item)).find((item) => {
    if (!item?.hiddenRuns) return false;
    const covered = coveredBodyVertices(kit, [item]);
    return skin.on.vertices.every((vertex) => covered[vertex]);
  });
  if (over) return over.label;
  for (const slot of TAILORED_SLOTS) {
    const piece = recipe.clothes[slot];
    const garment = piece && tailoredNamed(piece.garment);
    if (garment && isOver(kit, garment.making(piece.shape, piece.look.fabric), skin.on.vertices, skin.on.shares)) return garment.label;
  }
  return null;
};
