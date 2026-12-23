import { bucklePictureKey, bucklePictures, buckleOn, BUCKLE_ID } from './buckles';
import { framePictureKey, framePictures, glassesOn, lensPictureKey, lensPictures, LENSES_ID } from './eyewear';
import type { JewelleryPictures } from './jewellery';
import type { CharacterKit, KitItem } from './kit';
import type { CharacterRecipe } from './recipe';

/** What a character wears that is hard and made for it: glasses and buckles. */

/** All of it as add-ons, on a body whose kit vertices are at `positions` and with these on it. */
export const gearOn = (kit: CharacterKit, recipe: CharacterRecipe, positions: Float32Array, items: readonly KitItem[]): KitItem[] => {
  const belt = items.find(({ tailored }) => tailored?.slot === 'waist');
  const buckle = belt && buckleOn(belt, recipe, positions);
  return [...glassesOn(kit, recipe.glasses, positions), ...(buckle ? [buckle] : [])];
};

/** What the pictures of some gear are made from: they are the same while this is. */
export const gearPictureKey = (id: string, { glasses, clothes }: CharacterRecipe): string => {
  if (id === BUCKLE_ID) return bucklePictureKey(clothes);
  if (!glasses) return '';
  return id === LENSES_ID ? lensPictureKey(glasses) : framePictureKey(glasses);
};

/** The pictures of some gear a character wears: its colours, and as glTF packs it how rough it is (green) and how much of it is metal (blue). Null if it wears none. */
export const gearPictures = (id: string, { glasses, clothes }: CharacterRecipe): JewelleryPictures | null => {
  if (id === BUCKLE_ID) return bucklePictures(clothes);
  if (!glasses) return null;
  return id === LENSES_ID ? lensPictures(glasses) : framePictures(glasses);
};
