/**
 * THE MOUTH OF A VOICE
 *
 * How a mouth is held for what a voice says at a moment of a sound, worked out from the sound itself: no words are needed,
 * and nothing is prepared. A hiss is told by where its sound lies, a vowel by the two notes the mouth rings at (its
 * formants, from linear prediction), shut lips by a short gap between louder moments. It answers in speech shapes
 * (faceNames.ts), so any voice moves any face that has them.
 */

/** As much of a decoded sound as is needed: an AudioBuffer has it. */
export interface HeardSound {
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  getChannelData: (channel: number) => Float32Array;
}

/** How a vowel rings: its first two formants in hertz, for a man's voice. */
const VOWELS: readonly (readonly [shape: string, first: number, second: number])[] = [
  ['viseme_aa', 740, 1250],
  ['viseme_E', 570, 1830],
  ['viseme_I', 330, 2280],
  ['viseme_O', 500, 890],
  ['viseme_U', 360, 1010],
  // As in "blue", said further forward, and the "uh" of whatever is not stressed.
  ['viseme_U', 350, 1620],
  ['viseme_E', 510, 1420],
];
/** How near a vowel's notes have to be to be it, as a share of an octave. */
const NEARNESS = 0.23;
/** Higher voices come from smaller mouths, that ring higher by up to this: a man's, a woman's, a child's. */
const SIZES: readonly (readonly [pitch: number, higher: number])[] = [[130, 1], [210, 1.16], [320, 1.35]];

/** The voice is looked at in stretches this long, at two rates: the whole of what is heard, and what vowels ring at. */
const HISS_RATE = 16000;
const HISS_SAMPLES = 512;
const VOWEL_RATE = 10000;
const VOWEL_SAMPLES = 320;
const POLES = 10;
/** The spectrum a vowel's notes are looked for in: how many steps, from where to where. */
const STEPS = 128;
const [LOWEST, HIGHEST] = [180, 3300];

const smooth = (from: number, to: number, value: number): number => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

/** The size of each part of a sound of a length that is a power of two, from its lowest to half its rate. */
const powers = (samples: Float32Array): Float32Array => {
  const count = samples.length;
  const [re, im] = [Float32Array.from(samples), new Float32Array(count)];
  for (let at = 1, other = 0; at < count; at += 1) {
    let bit = count >> 1;
    for (; other & bit; bit >>= 1) other ^= bit;
    other ^= bit;
    if (at < other) [re[at], re[other]] = [re[other], re[at]];
  }
  for (let size = 2; size <= count; size *= 2) {
    const turn = (-2 * Math.PI) / size;
    for (let from = 0; from < count; from += size) for (let at = 0; at < size / 2; at += 1) {
      const [cos, sin] = [Math.cos(turn * at), Math.sin(turn * at)];
      const [a, b] = [from + at, from + at + size / 2];
      const [x, y] = [re[b] * cos - im[b] * sin, re[b] * sin + im[b] * cos];
      [re[b], im[b]] = [re[a] - x, im[a] - y];
      re[a] += x;
      im[a] += y;
    }
  }
  return Float32Array.from({ length: count / 2 }, (_, at) => re[at] ** 2 + im[at] ** 2);
};

/** The notes a voice rings at, in hertz, or null when it does not ring as a voice does. */
const formantsOf = (samples: Float32Array): { first: number; second: number } | null => {
  const count = samples.length;
  const like = new Float64Array(POLES + 1);
  for (let lag = 0; lag <= POLES; lag += 1) for (let at = lag; at < count; at += 1) like[lag] += samples[at] * samples[at - lag];
  if (like[0] < 1e-9) return null;
  // Linear prediction: how each sample follows from those before it, by Levinson's recursion.
  const by = new Float64Array(POLES + 1);
  by[0] = 1;
  let left = like[0] * 1.0001;
  for (let order = 1; order <= POLES; order += 1) {
    let sum = like[order];
    for (let at = 1; at < order; at += 1) sum += by[at] * like[order - at];
    const reflected = -sum / left;
    const before = by.slice();
    for (let at = 1; at < order; at += 1) by[at] = before[at] + reflected * before[order - at];
    by[order] = reflected;
    left *= 1 - reflected * reflected;
    if (left <= 0) return null;
  }
  let [last, before] = [0, 0];
  const peaks: { hertz: number; loud: number }[] = [];
  for (let step = 0; step <= STEPS; step += 1) {
    const hertz = LOWEST + ((HIGHEST - LOWEST) * step) / STEPS;
    let [re, im] = [0, 0];
    for (let at = 0; at <= POLES; at += 1) {
      const angle = (2 * Math.PI * hertz * at) / VOWEL_RATE;
      re += by[at] * Math.cos(angle);
      im -= by[at] * Math.sin(angle);
    }
    const now = 1 / (re * re + im * im);
    if (step > 1 && last > now && last >= before) peaks.push({ hertz: hertz - (HIGHEST - LOWEST) / STEPS, loud: last });
    before = last;
    last = now;
  }
  if (!peaks.length) return null;
  const [first, ...higher] = peaks;
  // Something faint between two notes is neither.
  const loudest = Math.max(0, ...higher.map(({ loud }) => loud));
  const second = higher.find(({ loud }) => loud > loudest * 0.03)?.hertz;
  // Two notes close together, as in "oh", can look like one.
  if (first.hertz > 1100) return { first: 420, second: first.hertz };
  return { first: first.hertz, second: second ?? first.hertz * 1.8 };
};

/** How high a voice speaks, in hertz, or 0 when a stretch of it has no pitch. */
const pitchOf = (samples: Float32Array): number => {
  const [from, to] = [Math.floor(VOWEL_RATE / 420), Math.ceil(VOWEL_RATE / 70)];
  const like = new Float32Array(to + 2);
  for (let lag = from - 1; lag <= to + 1; lag += 1) {
    let [sum, one, other] = [0, 1e-9, 1e-9];
    for (let at = lag; at < samples.length; at += 1) {
      sum += samples[at] * samples[at - lag];
      one += samples[at] ** 2;
      other += samples[at - lag] ** 2;
    }
    like[lag] = sum / Math.sqrt(one * other);
  }
  const best = Math.max(...like.subarray(from, to + 1));
  if (best < 0.5) return 0;
  for (let lag = from; lag <= to; lag += 1) if (like[lag] > best * 0.88 && like[lag] >= like[lag - 1] && like[lag] >= like[lag + 1]) return VOWEL_RATE / lag;
  return 0;
};

export class SoundMouth {
  /** How long the sound is, in seconds. */
  readonly seconds: number;
  private readonly channels: readonly Float32Array[];
  private readonly rate: number;
  /** How loud the voice is when it is loud, and what counts as silence. */
  private readonly loud: number;
  private readonly silent: number;
  /** How much higher than a man's its mouth rings. */
  private readonly higher: number;

  constructor(sound: HeardSound) {
    this.rate = sound.sampleRate;
    this.seconds = sound.length / sound.sampleRate;
    this.channels = Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_, channel) => sound.getChannelData(channel));
    const looks = Math.min(400, Math.max(1, Math.ceil(this.seconds / 0.03)));
    const levels = Float32Array.from({ length: looks }, (_, at) => this.levelAt(((at + 0.5) / looks) * this.seconds)).sort();
    this.loud = levels[Math.floor((looks - 1) * 0.92)];
    this.silent = Math.max(this.loud * 0.07, Math.min(this.loud * 0.2, levels[Math.floor((looks - 1) * 0.08)] * 1.8), 1e-4);
    const pitches: number[] = [];
    for (let at = 0; at < 60 && pitches.length < 15; at += 1) {
      const moment = ((at * 0.618034) % 1) * this.seconds;
      if (this.levelAt(moment) < this.loud * 0.5) continue;
      const pitch = pitchOf(this.stretch(moment, VOWEL_RATE, 400));
      if (pitch) pitches.push(pitch);
    }
    const pitch = pitches.sort((a, b) => a - b)[Math.floor(pitches.length / 2)] ?? 150;
    const over = SIZES.findIndex(([high]) => pitch < high);
    if (over === 0) this.higher = 1;
    else if (over < 0) this.higher = SIZES[SIZES.length - 1][1];
    else {
      const [[from, less], [to, more]] = [SIZES[over - 1], SIZES[over]];
      this.higher = less + ((more - less) * (pitch - from)) / (to - from);
    }
  }

  /** A stretch of the sound round a moment, at a rate, faded at its ends. */
  private stretch(seconds: number, rate: number, count: number): Float32Array {
    const step = this.rate / rate;
    const start = seconds * this.rate - (count * step) / 2;
    const out = new Float32Array(count);
    const wide = Math.max(1, Math.round(step));
    for (let at = 0; at < count; at += 1) {
      const from = Math.round(start + at * step);
      let sum = 0;
      for (const channel of this.channels) for (let more = 0; more < wide; more += 1) sum += channel[from + more] ?? 0;
      out[at] = (sum / (wide * this.channels.length)) * (0.54 - 0.46 * Math.cos((2 * Math.PI * at) / (count - 1)));
    }
    return out;
  }

  private levelAt(seconds: number): number {
    const [from, to] = [seconds - 0.012, seconds + 0.012].map((moment) => Math.min(this.channels[0].length, Math.max(0, Math.round(moment * this.rate))));
    let sum = 0;
    for (const channel of this.channels) for (let at = from; at < to; at += 3) sum += channel[at] ** 2;
    return Math.sqrt(sum / Math.max(1, ((to - from) / 3) * this.channels.length));
  }

  /** Adds how the mouth is held at a moment of the sound to `out`, by speech shapes, and returns how loud the voice is then, 0 to 1. */
  at(seconds: number, out: Record<string, number>): number {
    if (seconds < 0 || seconds > this.seconds) return 0;
    const add = (shape: string, amount: number) => { if (amount > 0.01) out[shape] = (out[shape] ?? 0) + amount; };
    const level = this.levelAt(seconds);
    const [before, after] = [this.levelAt(seconds - 0.085), this.levelAt(seconds + 0.085)];
    // Lips that shut between two louder moments, for as long as it takes to say a p.
    const shut = smooth(0.4, 0.16, level / Math.max(this.silent, Math.min(before, after))) * smooth(this.silent, this.loud * 0.4, Math.min(before, after));
    add('viseme_PP', shut);
    const voiced = smooth(this.silent, this.loud * 0.75, level);
    if (voiced < 0.02) return 0;
    const open = voiced ** 0.7 * (1 - shut);

    const spectrum = powers(this.stretch(seconds, HISS_RATE, HISS_SAMPLES));
    const hertz = HISS_RATE / HISS_SAMPLES;
    let [whole, high, highest, middle] = [1e-12, 0, 0, 0];
    spectrum.forEach((power, at) => {
      const note = at * hertz;
      if (note < 80) return;
      whole += power;
      if (note > 2600) { high += power; highest += power * note; }
      if (note > 700 && note < 2600) middle += power;
    });
    const hiss = smooth(0.38, 0.72, high / whole);
    if (hiss > 0) {
      const lies = highest / Math.max(high, 1e-12);
      const weak = smooth(0.14, 0.07, level / this.loud);
      const wide = smooth(4900, 4100, lies);
      add('viseme_FF', hiss * weak * 0.9);
      add('viseme_CH', hiss * (1 - weak) * wide * 0.9);
      add('viseme_SS', hiss * (1 - weak) * (1 - wide) * 0.9);
    }
    const rest = open * (1 - hiss);
    if (rest < 0.02) return voiced;
    // Hummed through the nose: nothing but low notes.
    const hummed = smooth(0.05, 0.015, middle / whole) * smooth(0.9, 0.5, level / this.loud);
    add('viseme_nn', rest * hummed * 0.7);
    const rung = rest * (1 - hummed);
    const samples = this.stretch(seconds, VOWEL_RATE, VOWEL_SAMPLES);
    for (let at = samples.length - 1; at > 0; at -= 1) samples[at] -= 0.94 * samples[at - 1];
    const notes = formantsOf(samples);
    if (!notes) {
      add('viseme_aa', rung * 0.5);
      return voiced;
    }
    const shares = VOWELS.map(([, first, second]) => {
      const [low, high] = [Math.log2(notes.first / this.higher / first), Math.log2(notes.second / this.higher / second)];
      return Math.exp(-(low * low + high * high) / (2 * NEARNESS * NEARNESS)) + 1e-6;
    });
    const all = shares.reduce((sum, share) => sum + share, 0);
    VOWELS.forEach(([shape], at) => add(shape, (rung * shares[at]) / all));
    return voiced;
  }
}

const heard = new WeakMap<object, SoundMouth>();

/** What a sound's voice does with a mouth; the same one again for the same sound. */
export const mouthOfSound = (sound: HeardSound): SoundMouth => {
  let mouth = heard.get(sound);
  if (!mouth) heard.set(sound, mouth = new SoundMouth(sound));
  return mouth;
};
