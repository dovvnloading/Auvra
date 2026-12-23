import { describe, expect, it } from 'vitest';
import { SoundMouth, type HeardSound } from '../../runtime/face/mouthFromSound';
import { mouthOfLine, spokenLine } from '../../runtime/face/spokenText';

const RATE = 44100;
/** A sound of one stretch after another, each `seconds` long. */
const soundOf = (parts: readonly { seconds: number; of: (at: number) => number }[], rate = RATE): HeardSound => {
  const data = Float32Array.from(parts.flatMap(({ seconds, of }) => Array.from({ length: Math.round(seconds * rate) }, (_, at) => of(at))));
  return { sampleRate: rate, length: data.length, numberOfChannels: 1, getChannelData: () => data };
};
/** A voice saying a vowel: a throat's pulses rung by a mouth. */
const vowel = (first: number, second: number, pitch = 120, size = 0.5, rate = RATE) => {
  const rings = [[first, 80], [second, 110], [second + 1100, 170]].map(([hertz, wide]) => {
    const r = Math.exp((-Math.PI * wide) / rate);
    return { a: 2 * r * Math.cos((2 * Math.PI * hertz) / rate), b: -r * r, one: 0, two: 0, gain: 1 - r };
  });
  return (at: number): number => {
    let now = at % Math.round(rate / pitch) < 3 ? 1 : 0;
    for (const ring of rings) {
      now = ring.gain * 8 * now + ring.a * ring.one + ring.b * ring.two;
      ring.two = ring.one;
      ring.one = now;
    }
    return now * size;
  };
};
/** Hiss, from a steady row of chances, with its low notes taken out as many times as asked. */
const hiss = (size: number, thinned: number) => {
  let seed = 7;
  const last = new Float64Array(thinned);
  return (): number => {
    seed = (seed * 16807) % 2147483647;
    let now = seed / 2147483647 - 0.5;
    for (let at = 0; at < thinned; at += 1) { const before = last[at]; last[at] = now; now -= before; }
    return now * size;
  };
};
const silence = { seconds: 0.4, of: () => 0 };
const most = (mouth: Record<string, number>): string => Object.entries(mouth).sort(([, a], [, b]) => b - a)[0]?.[0] ?? 'none';

describe('the mouth of a voice', () => {
  it.each([
    ['viseme_aa', 740, 1230], ['viseme_E', 530, 1800], ['viseme_I', 300, 2250], ['viseme_O', 480, 880],
  ] as const)('is held as in %s for that vowel, in a low voice and a high one', (shape, first, second) => {
    for (const [pitch, higher] of [[110, 1], [205, 1.15]]) {
      const mouth = new SoundMouth(soundOf([silence, { seconds: 0.5, of: vowel(first * higher, second * higher, pitch) }, silence]));
      const out: Record<string, number> = {};
      expect(mouth.at(0.65, out), `${shape} at ${pitch}`).toBeGreaterThan(0.8);
      expect(most(out), `${shape} at ${pitch}`).toBe(shape);
    }
  });

  it('shows teeth for a hiss, lips that meet for a gap in the voice, and nothing for silence', () => {
    const voice = vowel(740, 1230);
    const mouth = new SoundMouth(soundOf([{ seconds: 0.4, of: voice }, { seconds: 0.09, of: () => 0 }, { seconds: 0.4, of: voice }, { seconds: 0.4, of: hiss(0.2, 2) }, { seconds: 0.6, of: () => 0 }]));
    const at = (seconds: number) => { const out: Record<string, number> = {}; const loud = mouth.at(seconds, out); return { out, loud }; };
    expect(most(at(0.2).out)).toBe('viseme_aa');
    expect(most(at(0.445).out)).toBe('viseme_PP');
    expect(at(0.445).out.viseme_PP).toBeGreaterThan(0.8);
    expect(most(at(1.1).out)).toBe('viseme_SS');
    expect(at(1.6)).toEqual({ out: {}, loud: 0 });
    expect(at(-1).loud + at(99).loud).toBe(0);
  });

  it('opens as wide for a quiet recording as for a loud one, and for any rate', () => {
    for (const [size, rate] of [[0.02, 44100], [0.5, 22050], [0.5, 48000]] as const) {
      const mouth = new SoundMouth(soundOf([silence, { seconds: 0.5, of: vowel(740, 1230, 120, size, rate) }, silence], rate));
      const out: Record<string, number> = {};
      mouth.at(0.65, out);
      expect(out.viseme_aa, `${size} at ${rate}`).toBeGreaterThan(0.6);
    }
  });
});

describe('a written line', () => {
  const shapes = (text: string) => spokenLine(text).sounds.map(({ shape }) => shape.slice(7));

  it('is said by how its letters mostly sound', () => {
    expect(shapes('mama')).toEqual(['PP', 'aa', 'PP', 'aa']);
    expect(shapes('think')).toEqual(['TH', 'I', 'nn', 'kk']);
    expect(shapes('shoe five')).toEqual(['CH', 'O', 'FF', 'I', 'FF']);
    expect(shapes('city')).toEqual(['SS', 'I', 'DD', 'I']);
    expect(shapes('Café')).toEqual(['kk', 'aa', 'FF', 'E']);
    expect(shapes('2')).toEqual(shapes('too'));
    expect(shapes('こんにちは').length).toBeGreaterThan(2);
    expect(spokenLine('...')).toMatchObject({ sounds: [], words: [] });
  });

  it('takes its time, rests at the end of a sentence, and says when each word begins', () => {
    const line = spokenLine('One day. Two');
    expect(line.words.map(({ at }) => at)).toEqual([0, 4, 9]);
    const [, day, two] = line.words;
    expect(two.start - day.start).toBeGreaterThan(0.6);
    const quick = spokenLine('One day. Two', 2);
    expect(quick.words[2].start - quick.words[1].start).toBeCloseTo((two.start - day.start) / 2, 5);
  });

  it('moves the mouth smoothly from one sound to the next, and shuts it at the end', () => {
    const line = spokenLine('Hello there, my friend');
    let before: Record<string, number> = {};
    for (let now = 0; now < line.seconds + 0.2; now += 0.01) {
      const mouth: Record<string, number> = {};
      const said = mouthOfLine(line, now, mouth);
      expect(said).toBeLessThanOrEqual(1);
      for (const shape of new Set([...Object.keys(mouth), ...Object.keys(before)])) expect(Math.abs((mouth[shape] ?? 0) - (before[shape] ?? 0))).toBeLessThan(0.3);
      before = mouth;
    }
    expect(before).toEqual({});
  });
});
