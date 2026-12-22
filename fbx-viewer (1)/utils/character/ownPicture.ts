import { MOST_PICTURE } from './skinMarks';

/** Makes a picture of one's own ready to be kept in a character: square, and no larger than it has to be. */

const SIZES = [1024, 768, 512, 384] as const;

const dataUrl = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error('The picture could not be read.'));
  reader.readAsDataURL(blob);
});

export const ownPicture = async (file: Blob): Promise<string> => {
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file);
  } catch {
    throw new Error('That file is not a picture that can be read. Use a PNG, JPEG or WebP.');
  }
  try {
    for (const size of SIZES) {
      const across = Math.min(size, Math.max(picture.width, picture.height));
      const canvas = new OffscreenCanvas(across, across);
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const [wide, high] = [(picture.width / Math.max(picture.width, picture.height)) * across, (picture.height / Math.max(picture.width, picture.height)) * across];
      const [x, y] = [(across - wide) / 2, (across - high) / 2];
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(picture, x, y, wide, high);
      const { data } = ctx.getImageData(Math.floor(x), Math.floor(y), Math.max(1, Math.floor(wide)), Math.max(1, Math.floor(high)));
      let clear = false;
      for (let at = 3; at < data.length && !clear; at += 4) clear = data[at] < 250;
      if (!clear) {
        // White is no ink, so what is beside a picture that fills its frame is white.
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, across, across);
      }
      const url = await dataUrl(await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 }));
      if (url.length <= MOST_PICTURE) return url;
    }
  } finally {
    picture.close();
  }
  throw new Error('The picture is too large. Use a smaller one.');
};
