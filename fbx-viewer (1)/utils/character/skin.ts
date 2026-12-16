import type { CharacterKit } from './kit';
import type { CharacterRecipe } from './recipe';

/** Skin pictures are this many texels across. */
export const SKIN_SIZE = 2048;

/**
 * The stored skins a character's skin mixes, and how much of each: light or dark by its skin tone,
 * young or old by its age, female or male by its gender.
 */
export const skinLayers = (kit: CharacterKit, recipe: CharacterRecipe): [string, number][] => {
  const share = (value: number) => Math.min(1, Math.max(0, value));
  const dark = share(recipe.skinTone);
  // The old skins come in as the body goes from young (twenty-five) to old (ninety).
  const old = share(recipe.macros.age * 2 - 1);
  const male = share(recipe.macros.gender);
  const layers: [string, number][] = [];
  for (const [tone, toneShare] of [['light', 1 - dark], ['dark', dark]] as const) {
    for (const [age, ageShare] of [['young', 1 - old], ['old', old]] as const) {
      for (const [body, bodyShare] of [['female', 1 - male], ['male', male]] as const) {
        const weight = toneShare * ageShare * bodyShare;
        const name = kit.skins[`${tone}-${age}-${body}`];
        if (weight > 1 / 512 && name) layers.push([name, weight]);
      }
    }
  }
  return layers;
};

const layersKey = (layers: readonly [string, number][]): string => layers.map(([name, weight]) => `${name}:${weight.toFixed(4)}`).join('|');

/**
 * One character's skin picture, mixed from stored skins on a canvas. Mixing again while pictures
 * load keeps only the latest mix.
 */
export class SkinPicture {
  readonly canvas: OffscreenCanvas;
  private readonly context: OffscreenCanvasRenderingContext2D;
  private readonly pictures = new Map<string, Promise<ImageBitmap>>();
  private readonly urlOf: (name: string) => string;
  private drawn = '';
  private latest = 0;

  constructor(urlOf: (name: string) => string) {
    this.urlOf = urlOf;
    this.canvas = new OffscreenCanvas(SKIN_SIZE, SKIN_SIZE);
    const context = this.canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('The skin picture could not be drawn: this computer offers no canvas.');
    this.context = context;
  }

  private picture(name: string): Promise<ImageBitmap> {
    let picture = this.pictures.get(name);
    if (!picture) {
      picture = fetch(this.urlOf(name))
        .then((response) => {
          if (!response.ok) throw new Error(`The skin picture ${name} could not be loaded.`);
          return response.blob();
        })
        .then((blob) => createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }));
      picture.catch(() => this.pictures.delete(name));
      this.pictures.set(name, picture);
    }
    return picture;
  }

  /** Mixes `layers` into the canvas. Resolves true once it holds them, false if a later mix took over. */
  async paint(layers: readonly [string, number][]): Promise<boolean> {
    const key = layersKey(layers);
    const ticket = ++this.latest;
    if (key === this.drawn) return true;
    const pictures = await Promise.all(layers.map(([name]) => this.picture(name)));
    if (ticket !== this.latest) return false;
    // Each layer over the ones before at its share of the weight so far gives every layer its share of the whole.
    let total = 0;
    this.context.globalCompositeOperation = 'source-over';
    layers.forEach(([, weight], at) => {
      total += weight;
      this.context.globalAlpha = weight / total;
      this.context.drawImage(pictures[at], 0, 0, SKIN_SIZE, SKIN_SIZE);
    });
    this.context.globalAlpha = 1;
    this.drawn = key;
    return true;
  }

  /** The picture as it stands, as a JPEG. */
  jpeg(quality = 0.9): Promise<Blob> {
    return this.canvas.convertToBlob({ type: 'image/jpeg', quality });
  }

  /** Lets go of the stored skins it has loaded. */
  dispose(): void {
    for (const picture of this.pictures.values()) void picture.then((bitmap) => bitmap.close(), () => undefined);
    this.pictures.clear();
    this.drawn = '';
  }
}
