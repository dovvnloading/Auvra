import React, { useRef } from 'react';
import { TEETH, type TeethLook, type ToothId } from '../../utils/character/teeth';
import { ToothDrawing, toothPath } from './ToothDrawing';

/** The chart's size in its own units, near enough its size in pixels in a panel of the usual width. */
const WIDE = 320;
const HIGH = 312;
/** Half as wide and as high as the curve the biting edges stand along, and where the middle of each row's curve is. */
const REACH = [104, 93] as const;
const UPPER_AT = 144;
const TOOTH_HIGH = 31;
/** The gums are this deep, and cover the necks of the teeth by this much. */
const GUMS_DEEP = 26;
const GUMS_OVER = 9;
/** How wide teeth are beside one another, from the middle out. */
const WIDTHS = { upper: [8.5, 6.8, 7.6, 7, 6.8, 10, 9.5, 8.6], lower: [6, 6.4, 7, 7.2, 7.2, 10.8, 10.4, 9.2] } as const;

/** How far apart, in pixels, the places looked at along a drag are: less than the narrowest tooth. */
const DRAW_STEP = 5;

/** Picked teeth stand this far forward of the rest. */
const PICKED_STEP = 5;

interface Place { x: number; y: number; turn: number; wide: number }

/** Where each tooth stands: the rows are laid out along the edge of an oval, as an open mouth is seen from in front. */
const PLACES: readonly Place[] = (() => {
  const steps = 720;
  const on = (turn: number) => [REACH[0] * Math.sin(turn), -REACH[1] * Math.cos(turn)] as const;
  const along = [0];
  for (let step = 1; step <= steps; step += 1) {
    const [a, b] = [on(((step - 1) / steps) * (Math.PI / 2)), on((step / steps) * (Math.PI / 2))];
    along.push(along[step - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return TEETH.map(({ upper, left, number }) => {
    const widths = upper ? WIDTHS.upper : WIDTHS.lower;
    const scale = along[steps] / widths.reduce((sum, width) => sum + width, 0);
    const middle = (widths.slice(0, number - 1).reduce((sum, width) => sum + width, 0) + widths[number - 1] / 2) * scale;
    const turn = (along.findIndex((length) => length >= middle) / steps) * (Math.PI / 2);
    const [x, y] = on(turn);
    const [outX, outY] = [x / REACH[0] ** 2, y / REACH[1] ** 2];
    const length = Math.hypot(outX, outY);
    // The character's left is on the right, seen from in front.
    const side = left ? 1 : -1;
    const down = upper ? 1 : -1;
    const [toX, toY] = [(side * outX) / length, (down * outY) / length];
    return {
      x: WIDE / 2 + side * x + toX * TOOTH_HIGH,
      y: (upper ? UPPER_AT : HIGH - UPPER_AT) + down * y + toY * TOOTH_HIGH,
      turn: (Math.atan2(toX, -toY) * 180) / Math.PI,
      wide: widths[number - 1] * scale * 1.02,
    };
  });
})();

const gumPath = (upper: boolean): string => {
  const reach = TOOTH_HIGH - GUMS_OVER + GUMS_DEEP / 2;
  const [wide, high] = [REACH[0] + reach, REACH[1] + reach];
  const at = upper ? UPPER_AT : HIGH - UPPER_AT;
  const past = upper ? 1 : -1;
  return `M${WIDE / 2 - wide} ${at + past}V${at}A${wide} ${high} 0 0 ${upper ? 1 : 0} ${WIDE / 2 + wide} ${at}V${at + past}`;
};

export type PickHow = 'only' | 'add' | 'toggle';

export interface ToothChartProps {
  look: TeethLook;
  picked: ReadonlySet<ToothId>;
  onPick: (ids: readonly ToothId[], how: PickHow) => void;
  /** The tooth pointed at, here or on the character. */
  over: ToothId | null;
  onOver: (id: ToothId | null) => void;
  /** What stands in the middle of the mouth. */
  children: React.ReactNode;
}

/** Both rows of teeth as they are now, to pick some by clicking them or drawing across them. */
export const ToothChart: React.FC<ToothChartProps> = ({ look, picked, onPick, over, onOver, children }) => {
  const teeth = useRef<(SVGGElement | null)[]>([]);
  /** Where the pointer was last, while it is drawn across the teeth. */
  const drawn = useRef<{ x: number; y: number } | null>(null);
  /** The tooth the keys move from. */
  const entry = Math.max(0, TEETH.findIndex(({ id }) => picked.has(id)));

  // A quick hand reports few places on its way: the teeth between them were crossed too.
  const onDraw = (event: React.PointerEvent) => {
    const from = drawn.current;
    if (event.buttons !== 1) drawn.current = null;
    if (!from || event.buttons !== 1) return;
    drawn.current = { x: event.clientX, y: event.clientY };
    const steps = Math.ceil(Math.hypot(event.clientX - from.x, event.clientY - from.y) / DRAW_STEP);
    const crossed = new Set<ToothId>();
    for (let step = 1; step <= steps; step += 1) {
      const under = document.elementFromPoint(from.x + ((event.clientX - from.x) * step) / steps, from.y + ((event.clientY - from.y) * step) / steps);
      const at = teeth.current.findIndex((tooth) => tooth?.contains(under));
      if (at >= 0) crossed.add(TEETH[at].id);
    }
    const fresh = [...crossed].filter((id) => !picked.has(id));
    if (fresh.length) onPick(fresh, 'add');
  };

  const onKeyDown = (event: React.KeyboardEvent, at: number) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      onPick([TEETH[at].id], event.shiftKey || event.ctrlKey || event.metaKey ? 'toggle' : 'only');
      return;
    }
    const row = at < 16 ? 0 : 16;
    const next = event.key === 'ArrowLeft' ? Math.max(row, at - 1)
      : event.key === 'ArrowRight' ? Math.min(row + 15, at + 1)
      : event.key === 'ArrowUp' ? at % 16
      : event.key === 'ArrowDown' ? (at % 16) + 16
      : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    teeth.current[next]?.focus();
    onPick([TEETH[next].id], event.shiftKey ? 'add' : 'only');
  };

  return (
    <div className="relative mx-auto w-full max-w-[340px]">
      <svg viewBox={`0 0 ${WIDE} ${HIGH}`} role="listbox" aria-label="Teeth" aria-multiselectable className="block w-full touch-none select-none" onPointerMove={onDraw} onPointerUp={() => { drawn.current = null; }} onPointerLeave={() => onOver(null)}>
        {[true, false].map((upper) => <path key={String(upper)} d={gumPath(upper)} fill="none" stroke={look.gums} strokeWidth={GUMS_DEEP} strokeLinecap="butt" />)}
        {TEETH.map(({ id, label, number, upper }, at) => {
          const { x, y, turn, wide } = PLACES[at];
          const care = look.care[id];
          const chosen = picked.has(id);
          return (
            <g
              key={id}
              ref={(element) => { teeth.current[at] = element; }}
              role="option"
              aria-label={label}
              aria-selected={chosen}
              tabIndex={at === entry ? 0 : -1}
              transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${turn.toFixed(2)}) translate(0 ${chosen ? PICKED_STEP : 0})`}
              className="cursor-pointer outline-none [&:focus-visible>.edge]:stroke-ink"
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                // A finger would keep to the tooth it came down on, and drawing across the others would not reach them.
                if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
                drawn.current = { x: event.clientX, y: event.clientY };
                onPick([id], event.shiftKey || event.ctrlKey || event.metaKey ? 'toggle' : 'only');
              }}
              onPointerEnter={() => onOver(id)}
              onKeyDown={(event) => onKeyDown(event, at)}
            >
              <ToothDrawing number={number} wide={wide} high={TOOTH_HIGH} colour={care?.colour ?? look.colour} work={care?.work ?? null} gem={care?.gem ?? null} up={upper ? 1 : -1} />
              <path
                d={toothPath(number, wide, TOOTH_HIGH)}
                fill={over === id ? 'rgb(255 255 255 / 0.25)' : 'transparent'}
                strokeWidth={chosen ? 2.5 : 1.5}
                strokeLinejoin="round"
                className={`edge ${chosen ? 'stroke-accent' : over === id ? 'stroke-ink' : 'stroke-transparent'}`}
              />
            </g>
          );
        })}
        <text x={WIDE * 0.15} y={HIGH / 2 + 4} className="fill-ink-3 text-2xs">R<title>The character&rsquo;s right</title></text>
        <text x={WIDE * 0.85} y={HIGH / 2 + 4} textAnchor="end" className="fill-ink-3 text-2xs">L<title>The character&rsquo;s left</title></text>
      </svg>
      <div className="pointer-events-none absolute inset-x-[23%] inset-y-[23%] flex flex-col items-center justify-center gap-2 text-center [&_button]:pointer-events-auto">{children}</div>
    </div>
  );
};
