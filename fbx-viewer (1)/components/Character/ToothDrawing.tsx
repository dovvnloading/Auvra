import React from 'react';
import { CUT_OUTLINES } from '../../utils/character/stones';
import type { Gem, ToothWork } from '../../utils/character/teeth';

/**
 * A tooth drawn from in front, as the chart of teeth and the pictures of dental work show it: its gum line at 0, its
 * biting edge down at `high`, and its middle at 0 across.
 */

const METALS: Partial<Record<ToothWork, { body: string; light: string; edge: string }>> = {
  gold: { body: '#d9a130', light: '#ffe19a', edge: '#8a5f12' },
  silver: { body: '#a9b0ba', light: '#f2f5f9', edge: '#646b76' },
  rose: { body: '#d08d74', light: '#ffd3c0', edge: '#86503d' },
  black: { body: '#2b2d33', light: '#8b909c', edge: '#0d0e11' },
  frame: { body: '#d9a130', light: '#ffe19a', edge: '#8a5f12' },
};
const ROT = { body: '#6e4d27', dark: '#1d120a' } as const;

const n = (value: number): string => String(Math.round(value * 100) / 100);

/** The biting edge of each kind of tooth, from its right to its left: how far across, and how much short of `high`. */
const EDGES: Record<'incisor' | 'canine' | 'premolar' | 'molar', readonly (readonly [number, number])[]> = {
  incisor: [[0.78, 0], [-0.78, 0]],
  canine: [[0.82, 0.16], [0.2, -0.05], [-0.2, -0.05], [-0.82, 0.16]],
  premolar: [[0.78, 0.04], [0.42, 0], [0, 0.07], [-0.42, 0], [-0.78, 0.04]],
  molar: [[0.84, 0.03], [0.5, 0], [0, 0.07], [-0.5, 0], [-0.84, 0.03]],
};
const kindOf = (number: number): keyof typeof EDGES => (number <= 2 ? 'incisor' : number === 3 ? 'canine' : number <= 5 ? 'premolar' : 'molar');

/** The outline of a tooth `wide` and `high`, whole or with some of it gone. */
export const toothPath = (number: number, wide: number, high: number, work: ToothWork | null = null): string => {
  const half = wide / 2;
  const neck = `M${n(-half * 0.86)} 0Q0 ${n(-high * 0.2)} ${n(half * 0.86)} 0`;
  if (work === 'broken') {
    const jags = [[1, 0.52], [0.55, 0.4], [0.2, 0.56], [-0.2, 0.42], [-0.6, 0.6], [-1, 0.46]];
    return `${neck}Q${n(half)} ${n(high * 0.25)} ${jags.map(([x, y]) => `${n(half * x * 0.98)} ${n(high * y)}`).join('L')}Q${n(-half)} ${n(high * 0.25)} ${n(-half * 0.86)} 0Z`;
  }
  const edge = work === 'chipped'
    ? [[0.98, 0.42], [0.62, 0.3], [0.52, 0.16], [0.16, 0.12], [0.04, 0], [-0.78, 0]] as const
    : EDGES[kindOf(number)];
  const [first] = edge;
  const last = edge[edge.length - 1];
  const across = ([x, short]: readonly [number, number]) => `${n(half * x)} ${n(high * (1 - short))}`;
  const side = (x: number, short: number) => (work === 'chipped' && x > 0
    ? `Q${n(half)} ${n(high * 0.3)} ${across([x, short])}`
    : `C${n(half * x * 1.25)} ${n(high * 0.3)} ${n(half * Math.sign(x))} ${n(high * 0.6)} ${n(half * Math.sign(x))} ${n(high * (0.86 - short))}Q${n(half * Math.sign(x))} ${n(high * (1 - short))} ${across([x, short])}`);
  const back = `Q${n(-half)} ${n(high * (1 - last[1]))} ${n(-half)} ${n(high * (0.86 - last[1]))}C${n(-half)} ${n(high * 0.6)} ${n(-half * 0.98)} ${n(high * 0.3)} ${n(-half * 0.86)} 0Z`;
  return `${neck}${side(first[0], first[1])}L${edge.slice(1).map(across).join('L')}${back}`;
};

const GemDrawing: React.FC<{ gem: Gem; wide: number; high: number; up: 1 | -1; at: number }> = ({ gem, wide, high, up, at }) => {
  const dark = 'rgb(0 0 0 / 0.45)';
  if (gem.cut === 'studded') {
    const size = wide * 0.115;
    return (
      <>
        {[0.2, 0.42, 0.64, 0.86].flatMap((row, line) => (line % 2 ? [-0.5, 0, 0.5] : [-0.68, -0.23, 0.23, 0.68]).map((x) => (
          <circle key={`${row} ${x}`} cx={n(x * wide * 0.44)} cy={n(row * high)} r={n(size)} fill={gem.colour} stroke={dark} strokeWidth={n(size * 0.4)} />
        )))}
      </>
    );
  }
  const size = Math.min(wide * 0.34, high * 0.3);
  const outline = (scale: number) => `M${CUT_OUTLINES[gem.cut as Exclude<Gem['cut'], 'studded'>].map(([x, y]) => `${n(x * size * scale)} ${n(high * at - y * size * scale * up)}`).join('L')}Z`;
  return (
    <>
      <path d={outline(1.22)} fill="#e9edf2" stroke={dark} strokeWidth={n(size * 0.12)} />
      <path d={outline(1)} fill={gem.colour} />
      <path d={outline(0.55)} fill="#fff" opacity={0.38} />
    </>
  );
};

export interface ToothDrawingProps {
  /** Its number from the middle out, which says what kind of tooth it is. */
  number: number;
  wide: number;
  high: number;
  /** The colour of the enamel. */
  colour: string;
  work: ToothWork | null;
  gem: Gem | null;
  /** Which way up it is seen: -1 for a tooth of the lower row, whose stone stands on its head in its own measure. */
  up?: 1 | -1;
}

/** A tooth with its work and stone. */
export const ToothDrawing: React.FC<ToothDrawingProps> = ({ number, wide, high, colour, work, gem, up = 1 }) => {
  if (work === 'missing') return <path d={toothPath(number, wide * 0.92, high * 0.94)} fill="rgb(0 0 0 / 0.35)" stroke="rgb(255 255 255 / 0.35)" strokeDasharray="2.5 2.5" />;
  const metal = work ? METALS[work] : undefined;
  const line = Math.max(0.75, wide * 0.03);
  const filling = work === 'filled' ? { body: '#8f959f', light: '#d5dae1' } : { body: '#d9a130', light: '#ffe19a' };
  return (
    <>
      <path d={toothPath(number, wide, high, work)} fill={metal?.body ?? (work === 'rotten' ? ROT.body : colour)} stroke={metal?.edge ?? 'rgb(0 0 0 / 0.5)'} strokeWidth={n(line)} strokeLinejoin="round" />
      {work === 'frame' && <path transform={`translate(0 ${n(high * 0.2)})`} d={toothPath(number, wide * 0.62, high * 0.62)} fill={colour} stroke={metal?.edge} strokeWidth={n(line)} />}
      {work !== 'frame' && work !== 'rotten' && (
        <path d={`M${n(-wide * 0.3)} ${n(high * 0.16)}Q${n(-wide * 0.38)} ${n(high * 0.3)} ${n(-wide * 0.34)} ${n(high * (work === 'broken' ? 0.36 : 0.62))}`} fill="none" stroke={metal?.light ?? '#fff'} strokeWidth={n(wide * 0.09)} strokeLinecap="round" opacity={metal ? 0.95 : 0.5} />
      )}
      {(work === 'filled' || work === 'goldFilled') && (
        <>
          <path d={`M${n(-wide * 0.2)} ${n(high * 0.5)}Q${n(-wide * 0.24)} ${n(high * 0.36)} ${n(-wide * 0.02)} ${n(high * 0.38)}Q${n(wide * 0.24)} ${n(high * 0.36)} ${n(wide * 0.22)} ${n(high * 0.56)}Q${n(wide * 0.18)} ${n(high * 0.76)} ${n(-wide * 0.04)} ${n(high * 0.72)}Q${n(-wide * 0.22)} ${n(high * 0.72)} ${n(-wide * 0.2)} ${n(high * 0.5)}Z`} fill={filling.body} stroke="rgb(0 0 0 / 0.45)" strokeWidth={n(line)} />
          <path d={`M${n(-wide * 0.1)} ${n(high * 0.47)}Q0 ${n(high * 0.42)} ${n(wide * 0.1)} ${n(high * 0.46)}`} fill="none" stroke={filling.light} strokeWidth={n(wide * 0.06)} strokeLinecap="round" />
        </>
      )}
      {work === 'rotten' && (
        <>
          <ellipse cx={n(wide * 0.2)} cy={n(high * 0.68)} rx={n(wide * 0.2)} ry={n(high * 0.2)} fill={ROT.dark} />
          <ellipse cx={n(-wide * 0.22)} cy={n(high * 0.3)} rx={n(wide * 0.15)} ry={n(high * 0.15)} fill={ROT.dark} />
          <ellipse cx={n(-wide * 0.18)} cy={n(high * 0.82)} rx={n(wide * 0.1)} ry={n(high * 0.08)} fill={ROT.dark} opacity={0.8} />
          <path d={`M${n(-wide * 0.02)} ${n(high * 0.12)}Q${n(wide * 0.2)} ${n(high * 0.2)} ${n(wide * 0.24)} ${n(high * 0.34)}`} fill="none" stroke="#a9854f" strokeWidth={n(wide * 0.07)} strokeLinecap="round" opacity={0.7} />
        </>
      )}
      {gem && <GemDrawing gem={gem} wide={wide} high={high} up={up} at={work === 'broken' ? 0.25 : 0.5} />}
    </>
  );
};

/** One tooth in its gum, as the picture of a kind of work or a stone. */
export const ToothPicture: React.FC<{ colour: string; gums: string; work?: ToothWork | null; gem?: Gem | null }> = ({ colour, gums, work = null, gem = null }) => (
  <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden>
    <path d="M0 0H64V18Q58 25 51 18Q32 6 13 18Q6 25 0 18Z" fill={gums} />
    <g transform="translate(32 16)"><ToothDrawing number={1} wide={36} high={42} colour={colour} work={work} gem={gem} /></g>
  </svg>
);
