import { designOf, OWN_PICTURE, WORDS } from './designs';
import { markPicture } from './loadKit';
import type { Placed } from './skinMarks';
import { wordsLaid } from './tattooLetters';

/** Makes what is put on skin ready to paint: how much ink there is at each place, and of what colour. */

/** Pictures are made no larger than this many texels across, and words are drawn at a size that reads. */
const MOST_ACROSS = 1536;
const MOST_HIGH = 768;

const LINEAR = Float32Array.from({ length: 256 }, (_, value) => {
  const share = value / 255;
  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
});

/** A picture of one's own is kept in the character as text. Asking for that as if it were a file is refused by the app's own rules. */
const fromText = (url: string): Blob => {
  const [head, body = ''] = url.split(',', 2);
  return new Blob([Uint8Array.from(atob(body), (letter) => letter.charCodeAt(0))], { type: /^data:([^;]+)/.exec(head)?.[1] ?? 'image/webp' });
};

const loaded = new Map<string, Promise<ImageBitmap>>();
const load = (url: string): Promise<ImageBitmap> => {
  let picture = loaded.get(url);
  if (!picture) {
    picture = (url.startsWith('data:') ? Promise.resolve().then(() => fromText(url)) : fetch(url).then((answer) => {
      if (!answer.ok) throw new Error(`A picture for the skin could not be read (${answer.status}).`);
      return answer.blob();
    })).then((blob) => createImageBitmap(blob));
    // One that failed is asked for again.
    picture.catch(() => loaded.delete(url));
    loaded.set(url, picture);
  }
  return picture;
};

/** Words in one of the alphabets, black on white. */
export const drawnWords = async (words: string, letters: string): Promise<ImageData> => {
  const { style, capital, laid, wide, high } = wordsLaid(words, letters);
  const url = markPicture(`letters-${style}`);
  if (!url) throw new Error('The letters for these words are missing.');
  const sheet = await load(url);
  const size = Math.min(1, MOST_ACROSS / wide, MOST_HIGH / high);
  const canvas = new OffscreenCanvas(Math.ceil(wide * size), Math.ceil(high * size));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(canvas.width / wide, canvas.height / high);
  ctx.globalCompositeOperation = 'multiply';
  ctx.imageSmoothingQuality = 'high';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#000';
  for (const thing of laid) {
    if ('from' in thing) {
      const [x, y, across, tall] = thing.from;
      ctx.drawImage(sheet, x, y, across, tall, thing.x, thing.y, across, tall);
    } else if ('stroke' in thing) {
      ctx.lineWidth = thing.thick;
      ctx.beginPath();
      for (let at = 0; at < thing.stroke.length; at += 2) ctx.lineTo(thing.stroke[at], thing.stroke[at + 1]);
      ctx.stroke();
    } else {
      ctx.font = `600 ${capital * 1.3}px serif`;
      ctx.fillText(thing.other, thing.x, thing.y, thing.wide);
    }
  }
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
};

const read = async (url: string): Promise<ImageData> => {
  const picture = await load(url);
  const canvas = new OffscreenCanvas(picture.width, picture.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(picture, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
};

/**
 * Takes the white out of a picture: what is left is ink, as much of it as makes white what the picture shows. A picture
 * that is clear in places has its white kept. `tint` makes it all of one colour. Colours come out as the square root of
 * light, multiplied by how much ink there is.
 */
export const inkOf = ({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>, tint: string | null): Uint8ClampedArray<ArrayBuffer> => {
  let clear = false;
  for (let at = 3; at < data.length && !clear; at += 4) clear = data[at] < 250;
  const own = tint && [1, 3, 5].map((at) => Math.sqrt(LINEAR[Number.parseInt(tint.slice(at, at + 2), 16)]));
  const ink = new Uint8ClampedArray(width * height * 4);
  for (let at = 0; at < data.length; at += 4) {
    const [r, g, b] = [LINEAR[data[at]], LINEAR[data[at + 1]], LINEAR[data[at + 2]]];
    let cover = clear ? data[at + 3] / 255 : 1 - Math.min(r, g, b);
    if (own) {
      // Of one colour, its light parts are thin ink and its dark ones thick.
      if (!clear) cover = 1 - (0.2126 * r + 0.7152 * g + 0.0722 * b);
      for (let axis = 0; axis < 3; axis += 1) ink[at + axis] = own[axis] * cover * 255;
    } else {
      const bare = clear ? 0 : 1 - cover;
      if (cover > 0.002) [r, g, b].forEach((light, axis) => { ink[at + axis] = Math.sqrt(Math.max(0, clear ? light : (light - bare) / cover)) * cover * 255; });
    }
    ink[at + 3] = cover * 255;
  }
  return ink;
};

export const designPicture = async ({ design, words, letters, picture, colours }: Placed): Promise<ImageData> => {
  const url = design === OWN_PICTURE ? picture : design === WORDS ? null : markPicture(designOf(design)?.id ?? '');
  // One that this version does not have leaves the skin bare.
  if (!url && design !== WORDS) return new ImageData(1, 1);
  const drawn = url ? await read(url) : await drawnWords(words, letters);
  return new ImageData(inkOf(drawn, colours[0] ?? null), drawn.width, drawn.height);
};
