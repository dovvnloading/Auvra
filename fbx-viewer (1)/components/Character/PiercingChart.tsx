import React, { useId, useRef } from 'react';
import { FINISHES, PIERCING_AREAS, areaOf, type PiercingArea, type PiercingId, type PiercingSpot, type Piercings } from '../../utils/character/piercings';
import { JewelDrawing } from './JewelDrawing';
import type { PickHow } from './ToothChart';

/** The chart's size in its own units, near enough its size in pixels in a panel of the usual width. */
const WIDE = 320;
const HIGH = 232;

type Point = readonly [number, number];

/**
 * Each drawing has its own measure, laid on the chart by `at` and `scale`; one of a side is drawn for the character's
 * left, which is on the right as the character is seen, and mirrored for its right.
 */
const EAR = { at: [167, 7], scale: 0.5 } as const;
const FACE = { at: [160, -10], scale: 0.545 } as const;
const BODY = { at: [160, 6], scale: 1 } as const;

const EAR_PLACES: Readonly<Record<string, Point>> = {
  lobe: [220, 382], lobe2: [262, 364], lobe3: [298, 330], helix: [366, 232], helix2: [380, 158], helix3: [360, 90], forward: [192, 66], industrial: [222, 24],
  rook: [296, 148], daith: [222, 188], tragus: [186, 250], conch: [292, 250],
};
/** Where the other end of an industrial bar is. */
const BAR_END: Point = [412, 116];
/** How much of the bar shows, in hundredths of it: a little outside, under the rim, across the hollow, under the rim, outside. */
const BAR_SHOWN = '9 13 56 13 9';
/** From the middle of the face. */
const FACE_PLACES: Readonly<Record<string, Point>> = {
  nostril: [43, 236], nostril2: [35, 208], septum: [0, 262], bridge: [0, 122], brow: [124, 58], cheekbone: [118, 160],
  philtrum: [0, 288], beauty: [36, 292], vertical: [0, 344], labret: [0, 380], labret2: [36, 372], cheek: [108, 300], tongue: [230, 352],
};
const BODY_PLACES: Readonly<Record<string, Point>> = { collar: [27, 62], navel: [0, 196] };

const placeOn = ({ site, side }: PiercingSpot): Point => {
  const area = areaOf(site.region);
  const { at, scale } = area === 'ears' ? EAR : area === 'face' ? FACE : BODY;
  const [x, y] = (area === 'ears' ? EAR_PLACES : area === 'face' ? FACE_PLACES : BODY_PLACES)[site.id];
  const across = area === 'ears' ? at[0] - 160 + (x - 122) * scale : x * scale;
  return [160 + side * across, at[1] + y * scale];
};

const LINE = 'rgb(0 0 0 / 0.42)';
const SOFT = 'rgb(0 0 0 / 0.2)';
const GLOW = 'rgb(255 255 255 / 0.16)';

const Ear: React.FC<{ skin: string; hollow: string }> = ({ skin, hollow }) => (
  <g strokeLinecap="round" strokeLinejoin="round">
    <path
      d="M164 182C158 122 176 62 222 22C262 -10 328 -14 368 14C408 44 424 96 422 142C418 200 394 256 354 304C322 344 288 378 260 402C234 428 196 432 160 418C126 404 114 378 126 350C134 332 156 324 170 312C182 290 174 264 182 238C188 214 172 204 164 182Z"
      fill={skin} stroke={LINE} strokeWidth={5}
    />
    <path d="M250 14C308 -4 362 12 388 62C408 104 408 158 390 206" fill="none" stroke={GLOW} strokeWidth={13} />
    <path d="M178 186C174 118 196 70 238 48C284 26 334 40 354 80C378 126 376 172 358 214C346 246 320 278 296 304" fill="none" stroke={SOFT} strokeWidth={15} />
    <path d="M178 186C174 118 196 70 238 48C284 26 334 40 354 80C378 126 376 172 358 214C346 246 320 278 296 304" fill="none" stroke={LINE} strokeWidth={4} />
    <path d="M182 216C194 172 234 148 284 150C322 156 334 200 308 236C286 264 232 276 192 316C182 292 178 262 184 240Z" fill={hollow} stroke={LINE} strokeWidth={4} />
    <path d="M196 214C212 196 232 200 230 226C226 250 210 262 198 262C190 244 188 230 196 214Z" fill="rgb(0 0 0 / 0.5)" />
    <path d="M258 92C304 100 338 138 338 186C336 232 294 262 252 280C226 292 208 304 198 322" fill="none" stroke={GLOW} strokeWidth={11} />
    <path d="M168 196C182 208 192 226 188 250" fill="none" stroke={GLOW} strokeWidth={9} />
  </g>
);

const Eye: React.FC = () => (
  <g strokeLinecap="round">
    <path d="M52 104C66 82 104 80 126 96C112 118 72 124 52 104Z" fill="#e9e4de" stroke={LINE} strokeWidth={4} />
    <circle cx={92} cy={100} r={15} fill="#6b4a30" />
    <circle cx={92} cy={100} r={7} fill="#120c08" />
    <circle cx={87} cy={94} r={3.5} fill="#fff" />
    <path d="M50 103C64 78 106 76 130 94" fill="none" stroke="rgb(0 0 0 / 0.65)" strokeWidth={6} />
    <path d="M42 74C68 54 108 42 162 64" fill="none" stroke="rgb(30 18 10 / 0.7)" strokeWidth={9} />
  </g>
);

const Face: React.FC<{ skin: string; lips: string }> = ({ skin, lips }) => (
  <g strokeLinecap="round" strokeLinejoin="round">
    {[1, -1].map((side) => <path key={side} transform={`scale(${side} 1)`} d="M190 126C206 116 212 132 208 164C206 200 200 236 186 238" fill={skin} stroke={LINE} strokeWidth={4} />)}
    <path d="M-184 10C-196 140 -192 220 -166 290C-146 350 -108 410 -52 436C-22 452 22 452 52 436C108 410 146 350 166 290C192 220 196 140 184 10Z" fill={skin} stroke={LINE} strokeWidth={4.5} />
    {[1, -1].map((side) => <g key={side} transform={`scale(${side} 1)`}><Eye /></g>)}
    <path d="M-26 112C-28 160 -34 196 -47 226C-54 250 -34 260 -18 254C-8 268 8 268 18 254C34 260 54 250 47 226C34 196 28 160 26 112" fill="none" stroke={SOFT} strokeWidth={6} />
    <path d="M-47 226C-54 250 -34 260 -18 254C-8 268 8 268 18 254C34 260 54 250 47 226" fill="none" stroke={LINE} strokeWidth={4.5} />
    <path d="M0 120V226" stroke={GLOW} strokeWidth={16} />
    <path d="M-80 322C-52 304 -22 294 0 304C22 294 52 304 80 322C52 354 30 368 0 368C-30 368 -52 354 -80 322Z" fill={lips} stroke={LINE} strokeWidth={3.5} />
    <path d="M-80 322C-40 326 -20 330 0 329C20 330 40 326 80 322" fill="none" stroke="rgb(0 0 0 / 0.55)" strokeWidth={4} />
    <path d="M-30 348Q0 356 30 348" fill="none" stroke={GLOW} strokeWidth={8} />
  </g>
);

/** An open mouth beside the face, for the tongue. */
const Tongue: React.FC<{ lips: string }> = ({ lips }) => (
  <g transform="translate(230 338)" strokeLinecap="round" strokeLinejoin="round">
    <path d="M-52 -14C-32 -40 -10 -40 0 -34C10 -40 32 -40 52 -14C34 30 18 34 0 34C-18 34 -34 30 -52 -14Z" fill={lips} stroke={LINE} strokeWidth={3.5} />
    <path d="M-38 -13C-20 -26 20 -26 38 -13C28 12 14 20 0 20C-14 20 -28 12 -38 -13Z" fill="#2a0d0c" />
    <path d="M-26 -8C-16 -16 16 -16 26 -8C30 24 24 56 0 58C-24 56 -30 24 -26 -8Z" fill="#c9686a" stroke={LINE} strokeWidth={3.5} />
    <path d="M0 -6V4M0 26V42" fill="none" stroke={SOFT} strokeWidth={3.5} />
  </g>
);

const Torso: React.FC<{ skin: string }> = ({ skin }) => (
  <g strokeLinecap="round" strokeLinejoin="round">
    <path d="M-23 -10C-22 18 -24 32 -40 40C-62 48 -86 50 -96 72C-106 100 -110 140 -112 236H-74C-72 190 -72 150 -70 116C-66 150 -58 176 -60 236H60C58 176 66 150 70 116C72 150 72 190 74 236H112C110 140 106 100 96 72C86 50 62 48 40 40C24 32 22 18 23 -10Z" fill={skin} stroke={LINE} strokeWidth={2.4} />
    {[1, -1].map((side) => (
      <g key={side} transform={`scale(${side} 1)`} fill="none">
        <path d="M7 64C24 54 50 60 78 54" stroke={GLOW} strokeWidth={5} />
        <path d="M7 69C24 60 50 66 76 60" stroke={SOFT} strokeWidth={2.4} />
        <path d="M16 6C14 30 10 48 5 60" stroke={SOFT} strokeWidth={2.4} />
        <path d="M44 214C42 224 36 232 28 238" stroke={SOFT} strokeWidth={2.4} />
      </g>
    ))}
    <path d="M0 116V180" stroke={SOFT} strokeWidth={2.4} />
    <ellipse cy={204} rx={3} ry={4.4} fill="rgb(0 0 0 / 0.4)" />
  </g>
);

const mixed = (a: readonly number[], b: readonly number[], share: number): string => `rgb(${a.map((value, at) => Math.round(value + (b[at] - value) * share)).join(' ')})`;

/** How far from a mark, in the chart's units, a click still takes it: marks nearer one another share what is between them. */
const REACH = 10;

export interface PiercingChartProps {
  area: PiercingArea;
  worn: Piercings;
  /** How dark the skin is, 0 to 1. */
  tone: number;
  picked: ReadonlySet<PiercingId>;
  onPick: (id: PiercingId, how: PickHow) => void;
  /** The place pointed at, here or on the character. */
  over: PiercingId | null;
  onOver: (id: PiercingId | null) => void;
}

/** The ears, face or body as drawings, with every place that can be pierced and what is in it, to pick one by clicking it. */
export const PiercingChart: React.FC<PiercingChartProps> = ({ area, worn, tone, picked, onPick, over, onOver }) => {
  const marks = useRef(new Map<PiercingId, SVGGElement | null>());
  const clip = useId();
  const spots = PIERCING_AREAS.find(({ id }) => id === area)!.spots;
  const places = spots.map((spot) => ({ spot, at: placeOn(spot) }));
  /** The mark the keys move from. */
  const entry = spots.find(({ id }) => picked.has(id))?.id ?? spots[0].id;
  const skin = mixed([226, 180, 152], [92, 58, 42], tone);
  const hollow = mixed([188, 130, 106], [58, 33, 24], tone);
  const lips = mixed([190, 104, 98], [104, 52, 48], tone);

  const nearest = (event: React.PointerEvent<SVGSVGElement>): PiercingId | null => {
    const box = event.currentTarget.getBoundingClientRect();
    const [x, y] = [((event.clientX - box.left) / box.width) * WIDE, ((event.clientY - box.top) / box.height) * HIGH];
    const [best] = places.map(({ spot, at }) => ({ id: spot.id, off: Math.hypot(at[0] - x, at[1] - y) })).sort((a, b) => a.off - b.off);
    return best.off < REACH ? best.id : null;
  };

  const onKeyDown = (event: React.KeyboardEvent, from: { spot: PiercingSpot; at: Point }) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      onPick(from.spot.id, event.shiftKey || event.ctrlKey || event.metaKey ? 'toggle' : 'only');
      return;
    }
    const way = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, Point>)[event.key];
    if (!way) return;
    event.preventDefault();
    event.stopPropagation();
    // The nearest one that way, those straight ahead before those to the side.
    const [next] = places.flatMap(({ spot, at }) => {
      const [x, y] = [at[0] - from.at[0], at[1] - from.at[1]];
      const ahead = x * way[0] + y * way[1];
      return ahead > 1 ? [{ id: spot.id, cost: ahead + 2.5 * Math.abs(x * way[1] - y * way[0]) }] : [];
    }).sort((a, b) => a.cost - b.cost);
    if (!next) return;
    marks.current.get(next.id)?.focus();
    onPick(next.id, event.shiftKey ? 'add' : 'only');
  };

  return (
    <svg
      viewBox={`0 0 ${WIDE} ${HIGH}`}
      role="listbox"
      aria-label="Places to pierce"
      aria-multiselectable
      className={`mx-auto block w-full max-w-[380px] select-none rounded bg-well ${over ? 'cursor-pointer' : ''}`}
      onPointerMove={(event) => onOver(nearest(event))}
      onPointerLeave={() => onOver(null)}
      onPointerDown={(event) => {
        const id = event.button === 0 ? nearest(event) : null;
        if (id) onPick(id, event.shiftKey || event.ctrlKey || event.metaKey ? 'toggle' : 'only');
      }}
    >
      <clipPath id={clip}><rect width={WIDE} height={HIGH} rx={4} /></clipPath>
      <g clipPath={`url(#${clip})`}>
        {area === 'ears' && [1, -1].map((side) => (
          <g key={side} transform={`translate(160 ${EAR.at[1]}) scale(${side} 1) translate(${EAR.at[0] - 160} 0) scale(${EAR.scale}) translate(-122 0)`}><Ear skin={skin} hollow={hollow} /></g>
        ))}
        {area === 'face' && <g transform={`translate(${FACE.at.join(' ')}) scale(${FACE.scale})`}><Face skin={skin} lips={lips} /><Tongue lips={lips} /></g>}
        {area === 'body' && <g transform={`translate(${BODY.at.join(' ')}) scale(${BODY.scale})`}><Torso skin={skin} /></g>}
        <text x={8} y={HIGH - 8} className="fill-ink-3 text-2xs">{area === 'ears' ? 'Right' : 'R'}<title>The character&rsquo;s right</title></text>
        <text x={WIDE - 8} y={HIGH - 8} textAnchor="end" className="fill-ink-3 text-2xs">{area === 'ears' ? 'Left' : 'L'}<title>The character&rsquo;s left</title></text>
      </g>
      {places.map(({ spot, at }) => {
        const { id, label, site, side } = spot;
        const piercing = worn[id];
        const chosen = picked.has(id);
        const lit = over === id;
        const bar: Point = [160 + side * (EAR.at[0] - 160 + (BAR_END[0] - 122) * EAR.scale), EAR.at[1] + BAR_END[1] * EAR.scale];
        return (
          <g
            key={id}
            ref={(element) => { marks.current.set(id, element); }}
            role="option"
            aria-label={label}
            aria-selected={chosen}
            tabIndex={id === entry ? 0 : -1}
            className="outline-none [&:focus-visible>.mark]:stroke-ink"
            onKeyDown={(event) => onKeyDown(event, { spot, at })}
          >
            {site.id === 'industrial' && piercing && piercing.jewel !== 'empty' && (
              <>
                <path d={`M${at.join(' ')}L${bar.join(' ')}`} stroke="rgb(0 0 0 / 0.6)" strokeWidth={3.4} pathLength={100} strokeDasharray={BAR_SHOWN} />
                <path d={`M${at.join(' ')}L${bar.join(' ')}`} stroke={FINISHES.find(({ id: finish }) => finish === piercing.finish)!.hex} strokeWidth={2} pathLength={100} strokeDasharray={BAR_SHOWN} />
                <g transform={`translate(${bar.join(' ')}) scale(0.9)`}><JewelDrawing piercing={piercing} /></g>
              </>
            )}
            {piercing && <g transform={`translate(${at.join(' ')}) scale(${piercing.jewel === 'plug' || piercing.jewel === 'tunnel' ? 1 : 1.12})`}><JewelDrawing piercing={piercing} /></g>}
            {!piercing && <circle cx={at[0]} cy={at[1]} r={3.6} fill="rgb(0 0 0 / 0.4)" stroke="#fff" strokeOpacity={lit || chosen ? 1 : 0.75} strokeWidth={1.3} />}
            <circle cx={at[0]} cy={at[1]} r={chosen ? 8.5 : 7.5} fill="none" strokeWidth={chosen ? 2.2 : 1.4} className={`mark ${chosen ? 'stroke-accent' : lit ? 'stroke-ink' : 'stroke-transparent'}`} />
          </g>
        );
      })}
    </svg>
  );
};
