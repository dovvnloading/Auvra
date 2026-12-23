/**
 * How a mouth says a written line: which shape of speech is made when. There is no dictionary; letters are read by how they
 * mostly sound, which is as near as lips can be read. Signs of other scripts are said as open and shut sounds in turn.
 */

export interface SpokenSound { shape: string; start: number; seconds: number }

export interface SpokenLine {
  seconds: number;
  sounds: readonly SpokenSound[];
  /** Where each word begins: its place in the line and its moment. */
  words: readonly { at: number; start: number }[];
}

/** What letters sound as, the longest first, and how long that takes in seconds. */
const SOUNDS: readonly (readonly [letters: string, shape: string, seconds: number])[] = [
  ['tch', 'viseme_CH', 0.1], ['igh', 'viseme_aa', 0.18], ['ough', 'viseme_O', 0.18], ['augh', 'viseme_O', 0.18],
  ['th', 'viseme_TH', 0.09], ['sh', 'viseme_CH', 0.11], ['ch', 'viseme_CH', 0.1], ['ph', 'viseme_FF', 0.09], ['wh', 'viseme_U', 0.08], ['ck', 'viseme_kk', 0.08], ['ng', 'viseme_nn', 0.09], ['qu', 'viseme_kk', 0.09],
  ['oo', 'viseme_U', 0.17], ['ou', 'viseme_O', 0.17], ['ow', 'viseme_O', 0.17], ['oa', 'viseme_O', 0.17], ['oe', 'viseme_O', 0.17], ['oi', 'viseme_O', 0.18], ['oy', 'viseme_O', 0.18], ['aw', 'viseme_O', 0.17], ['au', 'viseme_O', 0.16],
  ['ee', 'viseme_I', 0.17], ['ea', 'viseme_I', 0.16], ['ie', 'viseme_I', 0.16], ['ey', 'viseme_E', 0.15], ['ai', 'viseme_E', 0.16], ['ay', 'viseme_E', 0.16], ['ew', 'viseme_U', 0.16], ['ue', 'viseme_U', 0.15],
  ['ar', 'viseme_aa', 0.17], ['er', 'viseme_RR', 0.13], ['ir', 'viseme_RR', 0.13], ['ur', 'viseme_RR', 0.13], ['or', 'viseme_O', 0.17],
  ['a', 'viseme_aa', 0.13], ['e', 'viseme_E', 0.11], ['i', 'viseme_I', 0.11], ['o', 'viseme_O', 0.13], ['u', 'viseme_aa', 0.11], ['y', 'viseme_I', 0.11],
  ['b', 'viseme_PP', 0.09], ['p', 'viseme_PP', 0.09], ['m', 'viseme_PP', 0.1], ['f', 'viseme_FF', 0.1], ['v', 'viseme_FF', 0.08], ['w', 'viseme_U', 0.08],
  ['t', 'viseme_DD', 0.07], ['d', 'viseme_DD', 0.07], ['n', 'viseme_nn', 0.08], ['l', 'viseme_nn', 0.08], ['r', 'viseme_RR', 0.08],
  ['s', 'viseme_SS', 0.1], ['z', 'viseme_SS', 0.09], ['j', 'viseme_CH', 0.09], ['c', 'viseme_kk', 0.08], ['k', 'viseme_kk', 0.08], ['g', 'viseme_kk', 0.08], ['q', 'viseme_kk', 0.08], ['x', 'viseme_SS', 0.12],
];
/** Said for signs no letters are known for, in turn. */
const OTHERS = ['viseme_kk', 'viseme_aa', 'viseme_DD', 'viseme_O', 'viseme_nn', 'viseme_E', 'viseme_SS', 'viseme_I'] as const;
const PAUSES: Readonly<Record<string, number>> = { ',': 0.2, ';': 0.26, ':': 0.26, '.': 0.42, '!': 0.42, '?': 0.42, '…': 0.55, '—': 0.25, '–': 0.25, '。': 0.42, '、': 0.2, '\n': 0.35 };
const BETWEEN_WORDS = 0.045;
/** The mouth begins before it is heard. */
const BEFORE = 0.07;
/** Numbers are said as words. */
const DIGITS = ['zero', 'wun', 'too', 'three', 'for', 'five', 'six', 'seven', 'ate', 'nine'];

/** A line as a mouth says it, `pace` times as fast as people mostly speak. */
export const spokenLine = (text: string, pace = 1): SpokenLine => {
  const sounds: SpokenSound[] = [];
  const words: { at: number; start: number }[] = [];
  let now = 0;
  const say = (shape: string, seconds: number) => {
    const last = sounds[sounds.length - 1];
    // The same twice is one, held a little longer.
    if (last?.shape === shape && now - last.start - last.seconds < 0.01) last.seconds += seconds * 0.35;
    else sounds.push({ shape, start: now, seconds });
    now = sounds[sounds.length - 1].start + sounds[sounds.length - 1].seconds;
  };
  for (const { 0: found, index } of text.matchAll(/[\p{L}\p{M}\p{N}'’]+|[^\s\p{L}\p{N}]|\n/gu)) {
    if (!/[\p{L}\p{N}]/u.test(found)) {
      now += PAUSES[found] ?? 0;
      continue;
    }
    if (words.length) now += BETWEEN_WORDS;
    words.push({ at: index, start: now });
    const word = found.normalize('NFC').replace(/[éÉ]/g, 'ay').normalize('NFD').replace(/[\p{M}'’]/gu, '').toLowerCase().replace(/\d/g, (digit) => DIGITS[Number(digit)]);
    for (let at = 0; at < word.length;) {
      const rest = word.slice(at);
      // An e at the end is not said, but in the shortest words.
      if (rest === 'e' && word.length > 3) break;
      const soft = /^c[eiy]/.test(rest);
      const known = soft ? ['c', 'viseme_SS', 0.1] as const : SOUNDS.find(([letters]) => rest.startsWith(letters));
      if (known) say(known[1], known[2]);
      else if (rest[0] !== 'h') say(OTHERS[(rest.codePointAt(0) ?? 0) % OTHERS.length], 0.12);
      at += known ? known[0].length : String.fromCodePoint(rest.codePointAt(0) ?? 32).length;
    }
  }
  const scale = 1 / Math.max(0.2, pace);
  return {
    seconds: BEFORE + now * scale,
    sounds: sounds.map(({ shape, start, seconds }) => ({ shape, start: BEFORE + start * scale, seconds: seconds * scale })),
    words: words.map(({ at, start }) => ({ at, start: BEFORE + start * scale })),
  };
};

/** How long each sound runs into those beside it, and how much sooner lips move than what they say is heard. */
const RUNS_INTO = 0.075;
const SOONER = 0.03;

const smooth = (value: number): number => {
  const share = Math.min(1, Math.max(0, value));
  return share * share * (3 - 2 * share);
};

/** Adds how the mouth is held at a moment of a line to `out`, by speech shapes, and returns how much is being said, 0 to 1. */
export const mouthOfLine = ({ sounds }: SpokenLine, seconds: number, out: Record<string, number>): number => {
  const now = seconds + SOONER;
  let said = 0;
  for (const { shape, start, seconds: long } of sounds) {
    if (start > now + RUNS_INTO) break;
    const amount = smooth((now - start) / RUNS_INTO + 0.5) - smooth((now - start - long) / RUNS_INTO + 0.5);
    if (amount <= 0) continue;
    // What is said fast is said with less of the mouth, but lips that have to meet do.
    const whole = shape === 'viseme_PP' || shape === 'viseme_FF' ? 1 : Math.min(1, 0.62 + 2.6 * long);
    out[shape] = (out[shape] ?? 0) + amount * whole;
    said += amount;
  }
  return Math.min(1, said);
};
