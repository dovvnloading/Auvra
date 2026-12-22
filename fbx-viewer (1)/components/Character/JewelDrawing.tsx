import React, { useId } from 'react';
import { FINISHES, type Piercing } from '../../utils/character/piercings';
import { CUT_OUTLINES } from '../../utils/character/stones';

/**
 * Jewellery drawn from in front, as the chart of piercings and the pictures of what can be worn show it. The hole it is
 * in is at 0, 0, and a stud's end is about 5 across from there.
 */

const EDGE = 'rgb(0 0 0 / 0.6)';

const outline = (cut: Piercing['cut'], size: number, x = 0, y = 0): string => (
  `M${CUT_OUTLINES[cut].map(([across, up]) => `${(x + across * size).toFixed(2)} ${(y - up * size).toFixed(2)}`).join('L')}Z`);

/** A colour in more or less light: `by` 0 is black and 1 the colour itself. */
const shaded = (hex: string, by: number): string => `rgb(${[1, 3, 5].map((at) => Math.round(parseInt(hex.slice(at, at + 2), 16) * by)).join(' ')})`;

/** Metal of a colour: light above, dark below with a little light from the ground, and a glint. */
const Ball: React.FC<{ colour: string; x?: number; y?: number; r: number }> = ({ colour, x = 0, y = 0, r }) => {
  const id = useId();
  return (
    <>
      <radialGradient id={id} cx={0.36} cy={0.3} r={0.78}>
        <stop offset={0} stopColor="#fff" />
        <stop offset={0.18} stopColor={shaded(colour, 0.94)} />
        <stop offset={0.62} stopColor={shaded(colour, 0.55)} />
        <stop offset={0.85} stopColor={shaded(colour, 0.32)} />
        <stop offset={1} stopColor={shaded(colour, 0.6)} />
      </radialGradient>
      <circle cx={x} cy={y} r={r} fill={`url(#${id})`} stroke={EDGE} strokeWidth={0.7} />
    </>
  );
};

const Stone: React.FC<{ colour: string; metal: string; cut: Piercing['cut']; r: number; x?: number; y?: number }> = ({ colour, metal, cut, r, x = 0, y = 0 }) => (
  <>
    <path d={outline(cut, r * 1.3, x, y)} fill={shaded(metal, 0.72)} stroke={EDGE} strokeWidth={0.7} strokeLinejoin="round" />
    <path d={outline(cut, r, x, y)} fill={shaded(colour, 0.74)} stroke="rgb(0 0 0 / 0.45)" strokeWidth={0.4} strokeLinejoin="round" />
    {CUT_OUTLINES[cut].map(([across, up], at, all) => {
      const [nextAcross, nextUp] = all[(at + 1) % all.length];
      const corners = [[across, up, 1], [nextAcross, nextUp, 1], [nextAcross, nextUp, 0.5], [across, up, 0.5]] as const;
      // Every other facet catches the light, those towards it most.
      return <path key={at} d={`M${corners.map(([dx, dy, far]) => `${(x + dx * far * r).toFixed(2)} ${(y - dy * far * r).toFixed(2)}`).join('L')}Z`} fill={(at + (up > across ? 1 : 0)) % 2 ? '#fff' : '#000'} opacity={up - across > 0 ? 0.42 : 0.2} />;
    })}
    <path d={outline(cut, r * 0.5, x, y)} fill={colour} />
    <path d={outline(cut, r * 0.24, x - r * 0.12, y - r * 0.14)} fill="#fff" opacity={0.85} />
  </>
);

/** A wire along a path: its edge, its body and the light along it. */
const Wire: React.FC<{ colour: string; d: string; thick: number }> = ({ colour, d, thick }) => (
  <g fill="none" strokeLinecap="round">
    <path d={d} stroke={EDGE} strokeWidth={thick + 1.2} />
    <path d={d} stroke={shaded(colour, 0.62)} strokeWidth={thick} />
    <path d={d} stroke={shaded(colour, 0.92)} strokeWidth={thick * 0.5} />
    <path d={d} stroke="#fff" strokeWidth={thick * 0.28} strokeDasharray="5 9" opacity={0.9} />
  </g>
);

const circle = (y: number, r: number): string => `M0 ${y - r}A${r} ${r} 0 1 1 -0.01 ${y - r}`;

const Chain: React.FC<{ colour: string; to: number }> = ({ colour, to }) => (
  <>
    <Wire colour={colour} d={circle(2.4, 2.4)} thick={1.1} />
    <path d={`M0 5V${to}`} stroke={EDGE} strokeWidth={2.2} strokeDasharray="1.8 0.7" />
    <path d={`M0 5V${to}`} stroke={shaded(colour, 0.85)} strokeWidth={1.2} strokeDasharray="1.8 0.7" />
  </>
);

/** What one piercing looks like. */
export const JewelDrawing: React.FC<{ piercing: Pick<Piercing, 'jewel' | 'finish' | 'cut' | 'stone'> }> = ({ piercing: { jewel, finish, cut, stone } }) => {
  const metal = FINISHES.find(({ id }) => id === finish)!.hex;
  switch (jewel) {
    case 'ball': return <Ball colour={metal} r={4.6} />;
    case 'gem': return <Stone colour={stone} metal={metal} cut={cut} r={4.6} />;
    case 'spike': return (
      <>
        <path d="M-3.4 -1.4Q0 -3.4 3.4 -1.4L0.4 10.4Q0 11.2 -0.4 10.4Z" fill={shaded(metal, 0.62)} stroke={EDGE} strokeWidth={0.7} strokeLinejoin="round" />
        <path d="M-2.7 -1.4Q-1 -2.4 0.4 -2.3L-0.1 9.4Z" fill={shaded(metal, 0.95)} />
        <path d="M-1.6 -1L-0.4 6.4" stroke="#fff" strokeWidth={0.7} strokeLinecap="round" opacity={0.9} />
      </>
    );
    case 'hoop': return <Wire colour={metal} d={circle(5.6, 5.6)} thick={2} />;
    case 'bead': return (
      <>
        <Wire colour={metal} d={circle(5.4, 5.4)} thick={1.8} />
        <Ball colour={metal} y={10.8} r={2.7} />
      </>
    );
    case 'horseshoe': return (
      <>
        <Wire colour={metal} d="M-3.4 9.6A5.4 5.4 0 1 1 3.4 9.6" thick={1.8} />
        <Ball colour={metal} x={-3.6} y={9.9} r={2.4} />
        <Ball colour={metal} x={3.6} y={9.9} r={2.4} />
      </>
    );
    case 'drop': return (
      <>
        <Chain colour={metal} to={9.4} />
        <Stone colour={stone} metal={metal} cut={cut} r={3.9} y={13.6} />
      </>
    );
    case 'cross': return (
      <>
        <Chain colour={metal} to={8.4} />
        <path d="M-1.1 8.2H1.1V11H4V13.2H1.1V19H-1.1V13.2H-4V11H-1.1Z" fill={shaded(metal, 0.82)} stroke={EDGE} strokeWidth={0.7} strokeLinejoin="round" />
      </>
    );
    case 'plug': return (
      <>
        <Ball colour={metal} r={7} />
        <circle r={5.2} fill="none" stroke="rgb(0 0 0 / 0.35)" strokeWidth={0.8} />
      </>
    );
    case 'tunnel': return (
      <>
        <circle r={5} fill="rgb(20 8 6 / 0.8)" />
        <Wire colour={metal} d={circle(0, 6)} thick={2.4} />
      </>
    );
    default: return (
      <>
        <ellipse rx={2.9} ry={3.3} fill="rgb(150 60 45 / 0.45)" />
        <ellipse rx={1.7} ry={2.1} fill="#160706" />
        <path d="M-1.2 1.9Q0 2.9 1.2 1.9" fill="none" stroke="rgb(255 220 205 / 0.7)" strokeWidth={0.7} strokeLinecap="round" />
      </>
    );
  }
};

/** Where each kind has its middle, down from the hole, for a picture of it alone. */
const MIDDLES: Partial<Record<Piercing['jewel'], number>> = { spike: 4, hoop: 5.6, bead: 6.6, horseshoe: 6, drop: 8.8, cross: 9.4 };

/** Jewellery as the picture on a tile. */
export const JewelPicture: React.FC<{ piercing: Pick<Piercing, 'jewel' | 'finish' | 'cut' | 'stone'> }> = ({ piercing }) => (
  <svg viewBox="-14 -14 28 28" className="h-full w-full" aria-hidden>
    <g transform={`translate(0 ${-(MIDDLES[piercing.jewel] ?? 0)})`}><JewelDrawing piercing={piercing} /></g>
  </svg>
);
