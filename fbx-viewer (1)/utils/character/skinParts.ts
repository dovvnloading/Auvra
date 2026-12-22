/** The two parts the body is drawn in, each with pictures of its own, and those pictures. */
export type SkinPart = 'face' | 'body';
export const SKIN_PARTS: readonly SkinPart[] = ['face', 'body'];
export type SkinPicture = 'colour' | 'normal' | 'surface';
export const SKIN_PICTURES: readonly SkinPicture[] = ['colour', 'normal', 'surface'];

/** The part of the body's laid-out picture each part's pictures show: its left and top edge, and its size. */
export const SKIN_WINDOWS: Readonly<Record<SkinPart, readonly [number, number, number, number]>> = {
  face: [0.655, 0.3476, 0.34, 0.34],
  body: [0, 0, 1, 1],
};

/** Whether a triangle of the body, by its corners' texture positions, lies wholly in the face's window. */
export const isFaceTriangle = (uvs: Float32Array, a: number, b: number, c: number): boolean => {
  const [left, top, width, height] = SKIN_WINDOWS.face;
  // A little in from the edge, so filtering never reads past it.
  const margin = 4 / 2048;
  for (const corner of [a, b, c]) {
    const u = (uvs[corner * 2] - left) / width;
    const v = (uvs[corner * 2 + 1] - top) / height;
    if (u < margin || u > 1 - margin || v < margin || v > 1 - margin) return false;
  }
  return true;
};
