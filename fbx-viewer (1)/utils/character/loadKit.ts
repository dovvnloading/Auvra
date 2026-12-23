import { CharacterKit } from './kit';
import { readFinder, type FinderModel } from './photoFinder';
import { readRecipe, type CharacterRecipe } from './recipe';

/** Where the editor serves the character kit and its pictures from. */
const KIT_URL = new URL('../../data/character/body.kit', import.meta.url).href;
const FINDER_URL = new URL('../../data/character/face-finder.bin', import.meta.url).href;
const PEOPLE_URL = new URL('../../data/character/people/people.json', import.meta.url).href;
const PORTRAIT_URLS = import.meta.glob('../../data/character/people/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const BEARD_URLS = import.meta.glob('../../data/character/beards/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const HAIR_URLS = import.meta.glob('../../data/character/hair/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const CLOTHES_URLS = import.meta.glob('../../data/character/clothes/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const STAGE_URLS = import.meta.glob('../../data/character/{poses,faces,paints,folk}/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const MARK_URLS = import.meta.glob('../../data/character/marks/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const TEXTURE_URLS = import.meta.glob('../../data/character/textures/*', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** Where a picture of the kit is served from. */
export const textureUrl = (name: string): string => {
  const url = TEXTURE_URLS[`../../data/character/textures/${name}`];
  if (!url) throw new Error(`The character kit has no picture called ${name}.`);
  return url;
};

/** Where the picture of a beard style is served from, if there is one. */
export const beardPicture = (id: string): string | null => BEARD_URLS[`../../data/character/beards/${id}.jpg`] ?? null;

/** Where the picture of a hair style is served from, if there is one. */
export const hairPicture = (id: string): string | null => HAIR_URLS[`../../data/character/hair/${id}.jpg`] ?? null;
/** Where the picture of a garment made to measure, or of a fabric, is served from, if there is one. */
export const clothesPicture = (id: string): string | null => CLOTHES_URLS[`../../data/character/clothes/${id}.jpg`] ?? null;
/** The picture of something to put on skin (designs.ts), or of an alphabet's letters. */
export const markPicture = (id: string): string | null => MARK_URLS[`../../data/character/marks/${id}.webp`] ?? null;

/** Where the picture of a pose, an expression or something to paint with is served from, if there is one. */
export const stagePicture = (set: 'poses' | 'faces' | 'paints' | 'folk', id: string): string | null => STAGE_URLS[`../../data/character/${set}/${id}.jpg`] ?? null;

let loading: Promise<CharacterKit> | null = null;

const fetchKit = async (): Promise<CharacterKit> => {
  const response = await fetch(KIT_URL);
  if (!response.ok || !response.body) throw new Error('The character kit could not be loaded.');
  const unpacked = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return new CharacterKit(unpacked);
};

/** The kit, loaded the first time it is asked for. A failed load is tried again on the next ask. */
export const loadCharacterKit = (): Promise<CharacterKit> => {
  loading ??= fetchKit().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
};

/** What finds a face on a photo, loaded when a photo is first opened. */
export const loadFaceFinder = async (): Promise<FinderModel> => {
  const response = await fetch(FINDER_URL);
  if (!response.ok) throw new Error('What finds faces on photos could not be loaded.');
  return readFinder(await response.arrayBuffer());
};

/** A person made beforehand, to start a character from or blend into one. */
export interface ReadyPerson {
  id: string;
  name: string;
  recipe: CharacterRecipe;
  /** Where their picture is served from, if there is one. */
  portrait: string | null;
}

let peopleLoading: Promise<readonly ReadyPerson[]> | null = null;

const fetchPeople = async (kit: CharacterKit): Promise<readonly ReadyPerson[]> => {
  const response = await fetch(PEOPLE_URL);
  if (!response.ok) throw new Error('The ready-made people could not be loaded.');
  const stored = await response.json() as readonly { id: string; name: string; recipe: unknown }[];
  return stored.map(({ id, name, recipe }) => ({ id, name, recipe: readRecipe(kit, recipe), portrait: PORTRAIT_URLS[`../../data/character/people/${id}.jpg`] ?? null }));
};

/** The ready-made people, loaded the first time they are asked for. A failed load is tried again on the next ask. */
export const loadReadyPeople = (kit: CharacterKit): Promise<readonly ReadyPerson[]> => {
  peopleLoading ??= fetchPeople(kit).catch((error: unknown) => {
    peopleLoading = null;
    throw error;
  });
  return peopleLoading;
};
