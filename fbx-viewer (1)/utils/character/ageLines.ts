/**
 * The lines age draws on a face and neck, each where skin creases when the face moves. They are painted into the
 * skin's pictures, as grooves with the skin swollen a little beside them. Places are the unshaped body's own
 * (decimetres, Y up, facing +Z), on the character's left; the right has the same lines, made uneven by the painter.
 */

interface AgeLine {
  /** How old, from 0 the young to 1 the old, a character is when the line first shows. */
  from: number;
  /** How deep it gets, in millimetres, and how wide it is, in decimetres. */
  deep: number;
  wide: number;
  /** The places it goes through across the front of the body, and what share of its depth it has at each: x, y, share. */
  through: readonly (readonly [number, number, number])[];
}

const AGE_LINES: readonly AgeLine[] = [
  // The forehead, from the middle out: they rise over the brows and die away at the temples.
  { from: 0.1, deep: 0.42, wide: 0.0125, through: [[0, 7.648, 0.7], [0.12, 7.654, 0.9], [0.27, 7.682, 1], [0.41, 7.655, 0.7], [0.51, 7.6, 0]] },
  { from: 0.16, deep: 0.46, wide: 0.0135, through: [[0, 7.73, 0.95], [0.14, 7.738, 1], [0.29, 7.768, 0.9], [0.43, 7.738, 0.6], [0.52, 7.69, 0]] },
  { from: 0.3, deep: 0.36, wide: 0.0125, through: [[0, 7.815, 0.8], [0.15, 7.826, 1], [0.28, 7.848, 0.7], [0.4, 7.826, 0]] },
  { from: 0.42, deep: 0.26, wide: 0.01, through: [[0.18, 7.588, 0], [0.31, 7.606, 1], [0.43, 7.574, 0]] },
  // Between the brows, and across the root of the nose.
  { from: 0.18, deep: 0.42, wide: 0.0125, through: [[0.052, 7.4, 0.2], [0.058, 7.49, 1], [0.076, 7.59, 0]] },
  { from: 0.45, deep: 0.24, wide: 0.01, through: [[0.098, 7.45, 0], [0.108, 7.51, 1], [0.124, 7.575, 0]] },
  { from: 0.4, deep: 0.28, wide: 0.012, through: [[0, 7.352, 1], [0.055, 7.36, 0.7], [0.1, 7.378, 0]] },
  // Out from the corners of the eyes.
  { from: 0.12, deep: 0.27, wide: 0.0082, through: [[0.496, 7.332, 0.1], [0.565, 7.378, 1], [0.64, 7.41, 0]] },
  { from: 0.08, deep: 0.3, wide: 0.0085, through: [[0.506, 7.294, 0.2], [0.585, 7.31, 1], [0.672, 7.314, 0]] },
  { from: 0.1, deep: 0.3, wide: 0.0085, through: [[0.502, 7.254, 0.2], [0.58, 7.238, 1], [0.668, 7.204, 0]] },
  { from: 0.28, deep: 0.25, wide: 0.0082, through: [[0.488, 7.21, 0], [0.556, 7.168, 1], [0.635, 7.108, 0]] },
  // Under the eyes.
  { from: 0.12, deep: 0.34, wide: 0.013, through: [[0.2, 7.165, 0.1], [0.256, 7.106, 1], [0.34, 7.078, 1], [0.43, 7.1, 0.6], [0.5, 7.155, 0]] },
  { from: 0.22, deep: 0.2, wide: 0.0075, through: [[0.22, 7.196, 0], [0.3, 7.152, 1], [0.385, 7.15, 1], [0.46, 7.188, 0]] },
  { from: 0.5, deep: 0.22, wide: 0.01, through: [[0.25, 7.05, 0], [0.34, 7.022, 1], [0.45, 7.048, 0]] },
  // From the nose down past the mouth: a broad fold, with a crease along the bottom of it.
  { from: 0.06, deep: 0.62, wide: 0.024, through: [[0.214, 6.98, 0], [0.236, 6.91, 0.8], [0.244, 6.825, 1], [0.264, 6.745, 1], [0.3, 6.67, 0.7], [0.338, 6.59, 0.4], [0.352, 6.51, 0]] },
  { from: 0.24, deep: 0.3, wide: 0.0085, through: [[0.22, 6.965, 0], [0.236, 6.91, 0.9], [0.244, 6.825, 1], [0.264, 6.745, 0.9], [0.3, 6.67, 0.5], [0.33, 6.605, 0]] },
  // From the mouth's corners down, and across under the lower lip.
  { from: 0.22, deep: 0.46, wide: 0.0165, through: [[0.29, 6.585, 0.2], [0.322, 6.51, 1], [0.336, 6.42, 0.7], [0.328, 6.33, 0]] },
  { from: 0.18, deep: 0.4, wide: 0.02, through: [[0, 6.428, 1], [0.08, 6.417, 0.8], [0.155, 6.38, 0]] },
  // Down the cheeks.
  { from: 0.45, deep: 0.32, wide: 0.0125, through: [[0.44, 6.88, 0], [0.482, 6.75, 1], [0.488, 6.63, 0.8], [0.47, 6.5, 0]] },
  { from: 0.58, deep: 0.28, wide: 0.0115, through: [[0.535, 6.93, 0], [0.58, 6.79, 1], [0.575, 6.6, 0]] },
  // Round the neck.
  { from: 0.04, deep: 0.45, wide: 0.02, through: [[0, 5.83, 1], [0.24, 5.87, 0.9], [0.5, 5.97, 0]] },
  { from: 0.14, deep: 0.5, wide: 0.022, through: [[0, 5.62, 1], [0.26, 5.66, 1], [0.54, 5.76, 0]] },
  { from: 0.35, deep: 0.36, wide: 0.018, through: [[0, 5.72, 0.7], [0.2, 5.75, 1], [0.44, 5.84, 0]] },
];

/** How many pieces all the lines come to. */
export const AGE_PIECES = AGE_LINES.reduce((sum, { through }) => sum + through.length - 1, 0);

/** The pieces' ends, four numbers each: from x, y to x, y. */
export const AGE_ENDS = Float32Array.from(AGE_LINES.flatMap(({ through }) => through.slice(1).flatMap(([x, y], at) => [through[at][0], through[at][1], x, y])));

/** The pieces' forms, four numbers each: how deep at either end (mm), how wide (below 0 for the last piece of its line), and from what age. */
export const AGE_FORMS = Float32Array.from(AGE_LINES.flatMap(({ through, deep, wide, from }) => through.slice(1).flatMap(([, , share], at) => (
  [through[at][2] * deep, share * deep, at === through.length - 2 ? -wide : wide, from]
))));
