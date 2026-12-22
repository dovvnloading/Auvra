import alphabets from '../../data/character/marks/letters.json';

/**
 * WORDS FOR TATTOOS
 *
 * Each alphabet is a sheet of hand-drawn letters (data/character/marks/letters-*.webp); letters.json has where each is on
 * it and how far it reaches to either side, band by band down its height, so they are set as close as they fit.
 */

/** Where it is on its sheet: x, y, width, height, how far its foot is below its top, and what is bare on its left and right in each band, -1 in those it is not in. */
type Glyph = readonly [x: number, y: number, wide: number, high: number, foot: number, left: readonly number[], right: readonly number[]];
interface Alphabet {
  /** How high capitals and small letters are, how thick its strokes, and how far apart letters are set. */
  capital: number;
  small: number;
  stem: number;
  gap: number;
  glyphs: Readonly<Record<string, Glyph>>;
}
const ALPHABETS = alphabets as unknown as Readonly<Record<string, Alphabet>>;

export const LETTER_STYLES = [
  { id: 'script', label: 'Flowing script' },
  { id: 'gothic', label: 'Blackletter' },
  { id: 'sailor', label: 'Sailor' },
  { id: 'hand', label: 'Handwritten' },
  { id: 'pen', label: 'Fine line' },
] as const;
const styleOf = (letters: string): string => (letters in ALPHABETS ? letters : LETTER_STYLES[0].id);

/** Something of some words: a letter from the sheet, a stroke of a pen, or a letter the sheet has not got. */
export type Laid =
  | { from: Glyph; x: number; y: number }
  | { stroke: readonly number[]; thick: number }
  | { other: string; x: number; y: number; wide: number };

export interface Words {
  style: string;
  capital: number;
  /** What there is to draw and how large it is, in the sheet's own pixels. */
  laid: readonly Laid[];
  wide: number;
  high: number;
}

/** Accents, over the middle of a letter from its top up: strokes as x, y in shares of a small letter's height. */
const OVER: Readonly<Record<string, readonly (readonly number[])[]>> = {
  '\u0301': [[-0.05, -0.16, 0.16, -0.42]], '\u0300': [[0.05, -0.16, -0.16, -0.42]], '\u0302': [[-0.2, -0.16, 0, -0.38, 0.2, -0.16]], '\u030c': [[-0.2, -0.38, 0, -0.16, 0.2, -0.38]],
  '\u0303': [[-0.24, -0.2, -0.1, -0.32, 0.08, -0.22, 0.24, -0.34]], '\u0304': [[-0.2, -0.26, 0.2, -0.26]], '\u0308': [[-0.16, -0.26, -0.16, -0.27], [0.16, -0.26, 0.16, -0.27]],
  '\u030a': [[-0.1, -0.26, 0, -0.36, 0.1, -0.26, 0, -0.16, -0.1, -0.26]], '\u0307': [[0, -0.26, 0, -0.27]],
};
/** Below its foot. */
const UNDER: Readonly<Record<string, readonly number[]>> = { '\u0327': [0.02, 0.02, 0.1, 0.16, -0.08, 0.3], '\u0328': [0.12, 0.02, 0.02, 0.18, 0.16, 0.28] };
/** Stops and signs, their feet at 0, in shares of a capital's height: how wide, then their strokes. */
const SIGNS: Readonly<Record<string, readonly [number, ...(readonly number[])[]]>> = {
  '.': [0.12, [0.06, -0.04, 0.06, -0.05]], ',': [0.14, [0.08, -0.05, 0.03, 0.12]], ':': [0.12, [0.06, -0.04, 0.06, -0.05], [0.06, -0.42, 0.06, -0.43]],
  ';': [0.14, [0.08, -0.05, 0.03, 0.12], [0.08, -0.42, 0.08, -0.43]], '\'': [0.1, [0.07, -0.98, 0.03, -0.8]], '"': [0.24, [0.07, -0.98, 0.05, -0.8], [0.2, -0.98, 0.18, -0.8]],
  '-': [0.34, [0.04, -0.34, 0.3, -0.34]], '/': [0.42, [0.02, 0.08, 0.4, -1]], '+': [0.5, [0.04, -0.38, 0.46, -0.38], [0.25, -0.6, 0.25, -0.16]],
  '(': [0.26, [0.22, -1.04, 0.07, -0.78, 0.03, -0.48, 0.07, -0.18, 0.22, 0.08]], ')': [0.26, [0.04, -1.04, 0.19, -0.78, 0.23, -0.48, 0.19, -0.18, 0.04, 0.08]],
  '#': [0.7, [0.24, -0.96, 0.12, 0], [0.56, -0.96, 0.44, 0], [0.04, -0.66, 0.68, -0.66], [0.02, -0.32, 0.64, -0.32]], '*': [0.36, [0.18, -0.98, 0.18, -0.68], [0.04, -0.91, 0.32, -0.75], [0.32, -0.91, 0.04, -0.75]],
};
/** Letters written as others are. */
const AS: Readonly<Record<string, string>> = { ß: 'ss', æ: 'ae', œ: 'oe', Æ: 'AE', Œ: 'OE', ø: 'o', Ø: 'O', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i', '’': '\'', '‘': '\'', '“': '"', '”': '"', '–': '-', '—': '-', '…': '...' };

const known = new Map<string, Words>();

const lay = (words: string, style: string): Words => {
  const { capital, small, stem, gap, glyphs } = ALPHABETS[style];
  const laid: Laid[] = [];
  const lines = (words.trim() || 'Abc').split(/\r?\n/).map((line) => [...line.normalize('NFD')].map((letter) => AS[letter] ?? letter).join(''));
  const rows: { from: number; left: number; right: number }[] = [];
  lines.forEach((line, row) => {
    const foot = row * capital * 1.62;
    const from = laid.length;
    let before: { glyph: Glyph; x: number } | null = null;
    let [left, right] = [Infinity, 0];
    /** Where the next thing begins if it is not a letter. */
    let next = 0;
    for (const letter of line) {
      const over = OVER[letter];
      const under = UNDER[letter];
      if ((over || under) && before) {
        const middle = before.x + before.glyph[2] / 2;
        for (const stroke of over ?? [under]) {
          laid.push({ stroke: stroke.map((value, at) => (at % 2 ? foot + (over ? -before!.glyph[4] : 0) : middle) + value * small), thick: stem * 0.7 });
        }
        continue;
      }
      if (/\s/.test(letter)) {
        next += capital * 0.36;
        before = null;
        continue;
      }
      const glyph = glyphs[letter];
      if (glyph) {
        const [, , wide, , up, bare] = glyph;
        let x = next;
        if (before) {
          // As near as the band where they come nearest lets it, but never far into the one before.
          let clear = -Infinity;
          const [beforeWide, beforeBare] = [before.glyph[2], before.glyph[6]];
          bare.forEach((own, band) => {
            for (const near of [band - 1, band, band + 1]) if (own >= 0 && (beforeBare[near] ?? -1) >= 0) clear = Math.max(clear, before!.x + beforeWide - beforeBare[near] - own);
          });
          x = Math.max(before.x + beforeWide * 0.45, clear === -Infinity ? next : clear + gap);
        }
        laid.push({ from: glyph, x, y: foot - up });
        before = { glyph, x };
        next = x + wide + Math.max(gap, capital * 0.02);
        left = Math.min(left, x);
        right = Math.max(right, x + wide);
        continue;
      }
      before = null;
      const sign = SIGNS[letter];
      const wide = (sign ? sign[0] : 0.7) * capital;
      if (sign) for (const stroke of sign.slice(1) as (readonly number[])[]) laid.push({ stroke: stroke.map((value, at) => (at % 2 ? foot : next) + value * capital), thick: stem * 0.82 });
      else laid.push({ other: letter, x: next, y: foot, wide });
      left = Math.min(left, next);
      right = Math.max(right, next + wide);
      next += wide + capital * 0.06;
    }
    rows.push({ from, left: Number.isFinite(left) ? left : 0, right });
  });
  // Every line about the same middle, with a little room round all of them.
  const room = capital * 0.12;
  const inner = Math.max(capital * 0.4, ...rows.map((row) => row.right - row.left));
  const top = capital * 1.42 + room;
  rows.forEach((row, at) => {
    const by = room + (inner - (row.right - row.left)) / 2 - row.left;
    for (let one = row.from; one < (rows[at + 1]?.from ?? laid.length); one += 1) {
      const thing = laid[one];
      laid[one] = 'stroke' in thing ? { ...thing, stroke: thing.stroke.map((value, axis) => value + (axis % 2 ? top : by)) } : { ...thing, x: thing.x + by, y: thing.y + top };
    }
  });
  return { style, capital, laid, wide: inner + 2 * room, high: top + (lines.length - 1) * capital * 1.62 + capital * 0.44 + room };
};

/** Words set in one of the alphabets. */
export const wordsLaid = (words: string, letters: string): Words => {
  const style = styleOf(letters);
  const key = `${style}|${words}`;
  const before = known.get(key);
  if (before) return before;
  if (known.size > 60) known.clear();
  const laid = lay(words, style);
  known.set(key, laid);
  return laid;
};
