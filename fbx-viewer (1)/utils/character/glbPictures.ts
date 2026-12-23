import { encodePng } from '../../texturing/png';

/** The pictures of a character's model, packed as a model file holds them. */

export interface Picture { bytes: Uint8Array; mimeType: string; width: number; height: number }

/** How wide and high something as large as `width` by `height` is, no side of it longer than `most`. */
const within = (width: number, height: number, most: number): [number, number] => {
  const scale = Math.min(1, most / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
};

export const canvasOf = (width: number, height: number): { canvas: OffscreenCanvas; context: OffscreenCanvasRenderingContext2D } => {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This computer offers no canvas to make pictures with.');
  context.imageSmoothingQuality = 'high';
  return { canvas, context };
};

/** A picture to draw with, its colours and what it lets through as they are in the file. */
export const drawable = (picture: Pick<Picture, 'bytes' | 'mimeType'>): Promise<ImageBitmap> =>
  createImageBitmap(new Blob([picture.bytes as Uint8Array<ArrayBuffer>], { type: picture.mimeType }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });

const written = async (canvas: OffscreenCanvas, mimeType: string, quality: number): Promise<Picture> => {
  const blob = await canvas.convertToBlob({ type: mimeType, quality });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mimeType, width: canvas.width, height: canvas.height };
};

/** What is drawn on a canvas as a picture that lets nothing through, no side of it longer than `most`. */
export const jpegOf = async (from: OffscreenCanvas, quality: number, most = Infinity): Promise<Picture> => {
  const [width, height] = within(from.width, from.height, most);
  if (width === from.width && height === from.height) return written(from, 'image/jpeg', quality);
  const { canvas, context } = canvasOf(width, height);
  context.drawImage(from, 0, 0, width, height);
  return written(canvas, 'image/jpeg', quality);
};

/** Half as wide and half as high: each texel the middle of four, colours counting by how much there is of them. */
const halved = (pixels: Uint8Array, width: number, height: number): Uint8Array => {
  const [across, down] = [width >> 1, height >> 1];
  const out = new Uint8Array(across * down * 4);
  for (let y = 0; y < down; y += 1) {
    for (let x = 0; x < across; x += 1) {
      const at = (y * 2 * width + x * 2) * 4;
      const four = [at, at + 4, at + width * 4, at + width * 4 + 4];
      const there = four.reduce((sum, texel) => sum + pixels[texel + 3], 0);
      const to = (y * across + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        out[to + channel] = Math.round(there ? four.reduce((sum, texel) => sum + pixels[texel + channel] * pixels[texel + 3], 0) / there : four.reduce((sum, texel) => sum + pixels[texel + channel], 0) / 4);
      }
      out[to + 3] = Math.round(there / 4);
    }
  }
  return out;
};

/** Pixels as a picture that keeps what it lets through, no side of it longer than `most`. */
export const pngOf = async (pixels: Uint8Array, width: number, height: number, most = Infinity): Promise<Picture> => {
  let [own, across, down] = [pixels, width, height];
  while (Math.max(across, down) > most && across > 1 && down > 1) {
    own = halved(own, across, down);
    across >>= 1;
    down >>= 1;
  }
  return { bytes: new Uint8Array(await (await encodePng(own, across, down, 4)).arrayBuffer()), mimeType: 'image/png', width: across, height: down };
};

/** A picture no side of which is longer than `most`: itself, if it is not. */
export const fitted = async (picture: Pick<Picture, 'bytes' | 'mimeType'>, most: number): Promise<Picture> => {
  const bitmap = await drawable(picture);
  try {
    const [width, height] = within(bitmap.width, bitmap.height, most);
    if (width === bitmap.width && height === bitmap.height) return { ...picture, width, height };
    const { canvas, context } = canvasOf(width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    return await written(canvas, picture.mimeType, 0.92);
  } finally {
    bitmap.close();
  }
};
