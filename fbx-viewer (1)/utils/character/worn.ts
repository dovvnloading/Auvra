import { beadsIn } from './beadwork';
import { dentureOf } from './dentistry';
import { coveredBodyVertices } from './fit';
import { takesBeads } from './hairBeads';
import { hairOf } from './hairLength';
import { jewelleryOf } from './jewellery';
import type { CharacterKit, KitItem } from './kit';
import { spotOnBody } from './piercedSkin';
import { spotOf, type PiercingId } from './piercings';
import { wornItemIds, type CharacterRecipe } from './recipe';

/** The add-ons a character wears, with teeth of its own, what is in its hair and what it is pierced with, on a body whose kit vertices are at `positions`. */
export const wornItems = (kit: CharacterKit, recipe: CharacterRecipe, positions: Float32Array): KitItem[] => {
  const items = wornItemIds(recipe)
    .map((id) => kit.item(id))
    .filter((item): item is KitItem => Boolean(item))
    .map((item) => (item.kind === 'teeth' ? dentureOf(kit, recipe.teeth).item : item.kind === 'hair' ? hairOf(kit, item, recipe.hairLength) : item));
  const hair = items.find(({ kind }) => kind === 'hair');
  const beads = hair?.grown && takesBeads(hair.id) ? beadsIn(kit, hair, recipe.hairBeads) : null;
  if (beads) items.push(beads);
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
  return over?.label ?? null;
};
