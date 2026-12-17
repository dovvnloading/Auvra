import { CharacterKit } from './kit';

/** Where the editor serves the character kit and its pictures from. */
const KIT_URL = new URL('../../data/character/body.kit', import.meta.url).href;
const TEXTURE_URLS = import.meta.glob('../../data/character/textures/*', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** Where a picture of the kit is served from. */
export const textureUrl = (name: string): string => {
  const url = TEXTURE_URLS[`../../data/character/textures/${name}`];
  if (!url) throw new Error(`The character kit has no picture called ${name}.`);
  return url;
};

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
