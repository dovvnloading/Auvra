import { EARS_ID, beastEarsOn, earPictureKey, earPictures } from './beastEars';
import { CLAWS_ID, TUSKS_ID, clawPictures, clawsOn, tuskPictures, tusksOn } from './claws';
import { HORNS_ID, hornPictureKey, hornPictures, hornsOn } from './horns';
import type { JewelleryPictures } from './jewellery';
import type { CharacterKit, KitItem } from './kit';
import { EARS_FUR_ID, TAIL_FUR_ID } from './pelt';
import type { CharacterRecipe } from './recipe';
import { TAIL_ID, tailOn, tailPictureKey, tailPictures } from './tails';

/** What grows on a character that grows on no person: horns, tusks, claws, an animal's ears and a tail. */

interface GrownPart {
  /** What of FantasySettings it is set by. */
  of: 'horns' | 'tusks' | 'claws' | 'beastEars' | 'tail';
  /** What the pictures are made from: they are the same while this is. */
  key: (recipe: CharacterRecipe) => string;
  pictures: (recipe: CharacterRecipe) => JewelleryPictures | null;
}

const PARTS: Readonly<Record<string, GrownPart>> = {
  [HORNS_ID]: { of: 'horns', key: ({ fantasy }) => hornPictureKey(fantasy.horns), pictures: ({ fantasy }) => hornPictures(fantasy.horns) },
  [TUSKS_ID]: { of: 'tusks', key: () => TUSKS_ID, pictures: tuskPictures },
  [CLAWS_ID]: { of: 'claws', key: ({ fantasy }) => fantasy.claws.colour, pictures: ({ fantasy }) => clawPictures(fantasy.claws) },
  [EARS_ID]: { of: 'beastEars', key: earPictureKey, pictures: earPictures },
  [TAIL_ID]: { of: 'tail', key: tailPictureKey, pictures: tailPictures },
};

/** The part with an id, or null if it is something else. */
export const grownPart = (id: string): GrownPart | null => (Object.hasOwn(PARTS, id) ? PARTS[id] : null);

export type GrownSetting = GrownPart['of'];
/** What an add-on is set by, if it is one of these or the fur of one. */
export const grownSettingOf = (id: string): GrownSetting | null => grownPart(id === EARS_FUR_ID ? EARS_ID : id === TAIL_FUR_ID ? TAIL_ID : id)?.of ?? null;

/** All of it as add-ons, on a body whose kit vertices are at `positions` and with `items` on it. */
export const grownOn = (kit: CharacterKit, recipe: CharacterRecipe, positions: Float32Array, items: readonly KitItem[]): KitItem[] => {
  const { horns, tusks, claws } = recipe.fantasy;
  return [
    ...[hornsOn(kit, horns, positions), tusksOn(kit, tusks, positions), clawsOn(kit, claws, positions, items)].filter((item) => item !== null),
    ...beastEarsOn(kit, recipe, positions, items),
    ...tailOn(kit, recipe, positions),
  ];
};
