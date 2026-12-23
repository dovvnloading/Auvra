import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Spot } from '../../utils/character/photoMatch';
import type { PhotoPoint } from '../../utils/character/photoPoints';
import { isEditableTarget } from '../../utils/history';
import { CompareIcon, FrameIcon, ImageIcon, LinkIcon, RedoIcon, UndoIcon } from '../UI/Icons';
import { Button, IconButton, Segmented, Spinner } from '../UI/kit';
import { ASKED, type PhotoWork } from './usePhotoMatch';

/** Where a photo lies on the board: its upper left corner, in the board's pixels, and how many of them one of its own is. */
export interface PhotoPlace { x: number; y: number; scale: number }

export type PhotoLayout = 'beside' | 'over';
const LAYOUTS: readonly { value: PhotoLayout; label: string; hint: string }[] = [
  { value: 'beside', label: 'Side by side', hint: 'The photo beside the character' },
  { value: 'over', label: 'On top', hint: 'The photo laid over the character, as see-through as you like' },
];

/** Marks joined by thin lines, so that what they outline can be told. */
const LINES: Record<'front' | 'side', readonly (readonly string[])[]> = {
  front: [
    ...['l', 'r'].flatMap((side) => [
      ['eye-out', 'lid-top', 'eye-in', 'lid-bottom', 'eye-out'].map((id) => `${id}-${side}`),
      ['brow-in', 'brow-top', 'brow-out'].map((id) => `${id}-${side}`),
      [`wing-${side}`, 'nose-base'],
    ]),
    ['mouth-l', 'lip-peak-l', 'lip-top', 'lip-peak-r', 'mouth-r', 'lip-bottom', 'mouth-l'],
    ['mouth-l', 'lip-over', 'mouth-r', 'lip-under', 'mouth-l'],
    ['temple-l', 'cheek-l', 'jaw-l', 'jaw-low-l', 'chin-side-l', 'chin', 'chin-side-r', 'jaw-low-r', 'jaw-r', 'cheek-r', 'temple-r'],
  ],
  side: [['brow-front', 'nose-root', 'nose-tip', 'nose-base', 'lip-front', 'lips-meet', 'lower-lip-front', 'chin-dip', 'chin-front', 'chin', 'jaw-back', 'ear-low']],
};

/** How near the pointer has to be to a mark to take it, in pixels. */
const REACH = 12;
/** The least and the most of a photo's pixels to one on the board, against fitting all of it in. */
const ZOOM = { least: 0.6, most: 24 } as const;
/** The room round a face that is framed, against its size. */
const ROOM = 0.55;
/** The magnifier: how wide it is, and how many times as large what is in it is as on the board. */
const [GLASS, GLASS_BY] = [148, 4];

export interface PhotoBoardProps {
  work: PhotoWork;
  points: readonly PhotoPoint[];
  layout: PhotoLayout;
  onLayout: (layout: PhotoLayout) => void;
  /** How much of the photo there is, laid over the character. */
  cover: number;
  onCover: (cover: number) => void;
  place: PhotoPlace | null;
  onPlace: (place: PhotoPlace) => void;
  /** Whether the character is seen as the photo sees the person. */
  linked: boolean;
  onLink: () => void;
}

/** A photo with the places of the face marked on it, to drag to where they are. */
export const PhotoBoard: React.FC<PhotoBoardProps> = ({ work, points, layout, onLayout, cover, onCover, place, onPlace, linked, onLink }) => {
  const board = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const { view, task } = work;
  const photo = work.photos[view];
  const marked = work.marks[view];
  const own = work.own[view];

  useLayoutEffect(() => {
    const element = board.current;
    if (!element) return undefined;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    measure();
    return () => watch.disconnect();
  }, []);

  const fits = photo && size ? Math.min(size.width / photo.width, size.height / photo.height) : 1;
  /** Shows the face, or all of the photo while it has not been found. */
  const frame = useCallback(() => {
    if (!photo || !size) return;
    const spots = Object.values(marked);
    let [left, top, right, bottom] = [0, 0, photo.width, photo.height];
    if (spots.length) {
      const [xs, ys] = [spots.map(([x]) => x), spots.map(([, y]) => y)];
      [left, top, right, bottom] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      const room = Math.max(right - left, bottom - top) * ROOM;
      // There is more of a head above its brows than there is below its chin.
      [left, top, right, bottom] = [left - room * 0.7, top - room * 1.15, right + room * 0.7, bottom + room * 0.6];
    }
    const scale = Math.min(size.width / (right - left), size.height / (bottom - top));
    onPlace({ scale, x: size.width / 2 - ((left + right) / 2) * scale, y: size.height / 2 - ((top + bottom) / 2) * scale });
  }, [marked, onPlace, photo, size]);
  // A new photo, a face that was found on it, and another size of the board are framed anew.
  const framed = useRef('');
  const wanted = `${photo?.url} ${Object.keys(marked).length > 0} ${size?.width} ${size?.height}`;
  useLayoutEffect(() => {
    if (framed.current === wanted) return;
    framed.current = wanted;
    frame();
  }, [frame, wanted]);
  useEffect(() => { setPicked(null); setOver(null); }, [photo]);

  // Undoing goes on wherever the focus is, as everywhere in the editor.
  const { undo, redo } = work;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || isEditableTarget(event.target)) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      if (key === 'y' || event.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [redo, undo]);

  const at = ([x, y]: Spot): [number, number] => (place ? [place.x + x * place.scale, place.y + y * place.scale] : [0, 0]);
  const onPhoto = (event: { clientX: number; clientY: number }): Spot => {
    const box = board.current!.getBoundingClientRect();
    return [(event.clientX - box.left - place!.x) / place!.scale, (event.clientY - box.top - place!.y) / place!.scale];
  };
  const nearest = (event: { clientX: number; clientY: number }): string | null => {
    if (!place) return null;
    const box = board.current!.getBoundingClientRect();
    const [px, py] = [event.clientX - box.left, event.clientY - box.top];
    let [best, far]: [string | null, number] = [null, REACH];
    for (const { id } of points) {
      const spot = marked[id] ?? own[id];
      if (!spot) continue;
      const [x, y] = at(spot);
      const off = Math.hypot(x - px, y - py);
      if (off < far) [best, far] = [id, off];
    }
    return best;
  };

  // The wheel must not scroll or zoom the page as well, which only a listener of its own can see to.
  const zoomAt = (event: WheelEvent) => {
    event.preventDefault();
    if (!place || !photo) return;
    const box = board.current!.getBoundingClientRect();
    const [px, py] = [event.clientX - box.left, event.clientY - box.top];
    const scale = Math.min(fits * ZOOM.most, Math.max(fits * ZOOM.least, place.scale * Math.exp(-event.deltaY * 0.0014)));
    const by = scale / place.scale;
    onPlace({ scale, x: px - (px - place.x) * by, y: py - (py - place.y) * by });
  };
  const zoomNow = useRef(zoomAt);
  zoomNow.current = zoomAt;
  useEffect(() => {
    const element = board.current;
    if (!element) return undefined;
    const zoom = (event: WheelEvent) => zoomNow.current(event);
    element.addEventListener('wheel', zoom, { passive: false });
    return () => element.removeEventListener('wheel', zoom);
  }, []);

  const press = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!photo || !place || event.button > 1 || (event.target as Element).closest('[data-over-photo]')) return;
    const element = event.currentTarget;
    element.focus({ preventScroll: true });
    if (task && event.button === 0) {
      work.click(onPhoto(event), Math.max(photo.width / 500, 5 / place.scale));
      return;
    }
    const id = event.button === 0 ? nearest(event) : null;
    if (id && !marked[id]) {
      work.putBack(id);
      setPicked(id);
      return;
    }
    element.setPointerCapture(event.pointerId);
    const from = { x: event.clientX, y: event.clientY, place };
    let moved = false;
    let frameAt = 0;
    let last: Spot = [0, 0];
    // From where it is, not from the pointer, so that taking hold of a mark does not move it.
    const start = id ? marked[id] : null;
    setPicked(id);
    const move = (next: PointerEvent) => {
      const [dx, dy] = [next.clientX - from.x, next.clientY - from.y];
      if (!moved && Math.hypot(dx, dy) < 2) return;
      if (!id || !start) {
        moved = true;
        onPlace({ ...from.place, x: from.place.x + dx, y: from.place.y + dy });
        return;
      }
      if (!moved) {
        moved = true;
        setHeld(id);
        work.hold();
      }
      last = [Math.min(photo.width, Math.max(0, start[0] + dx / from.place.scale)), Math.min(photo.height, Math.max(0, start[1] + dy / from.place.scale))];
      if (!frameAt) frameAt = requestAnimationFrame(() => { frameAt = 0; work.move(id, last); });
    };
    const end = () => {
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', end);
      element.removeEventListener('pointercancel', end);
      if (frameAt) cancelAnimationFrame(frameAt);
      setHeld(null);
      if (id && moved) {
        work.move(id, last);
        work.letGo();
      }
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
  };

  const type = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' && task) {
      event.stopPropagation();
      work.start(null);
      return;
    }
    if (!picked || !marked[picked] || !place) return;
    const ways: Record<string, Spot> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const way = ways[event.key];
    if (way) {
      event.preventDefault();
      event.stopPropagation();
      const by = (event.shiftKey ? 6 : 1) / place.scale;
      if (!event.repeat) work.hold();
      work.move(picked, [marked[picked][0] + way[0] * by, marked[picked][1] + way[1] * by]);
      work.letGo();
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      event.stopPropagation();
      work.leaveOut(picked);
    }
  };

  const named = held ?? over ?? picked;
  const label = useMemo(() => {
    const point = points.find(({ id }) => id === named);
    return point ? `${point.label}${point.side ? (point.side > 0 ? ' (their left)' : ' (their right)') : ''}` : null;
  }, [named, points]);

  const asked = task?.kind === 'place' ? ASKED[task.view][task.spots.length].ask : task?.kind === 'colour' ? `Click the ${{ skin: 'skin', eyes: 'colour of an eye', brows: 'brow', hair: 'hair' }[task.part]} on the photo to take its colour` : null;
  const glass = held && marked[held] && photo && place ? { spot: marked[held], scale: place.scale * GLASS_BY } : null;

  return (
    <div
      ref={board}
      role="application"
      aria-label="Photo with the places of the face marked on it"
      tabIndex={0}
      onPointerDown={press}
      onPointerMove={(event) => { if (!held && !task && event.buttons === 0) setOver(nearest(event)); }}
      onPointerLeave={() => setOver(null)}
      onKeyDown={type}
      onDragOver={(event) => { event.preventDefault(); setDropping(true); }}
      onDragLeave={() => setDropping(false)}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setDropping(false);
        const [file] = event.dataTransfer.files;
        if (file) work.open(file, view);
      }}
      className={`absolute inset-y-0 left-0 select-none overflow-hidden outline-none ${layout === 'beside' ? 'w-1/2 border-r border-line bg-ground' : 'w-full'} ${dropping ? 'ring-2 ring-inset ring-accent' : ''}`}
      style={{ cursor: task ? 'crosshair' : held ? 'none' : over ? 'grab' : undefined, touchAction: 'none' }}
    >
      {photo && place && (
        <img
          src={photo.url}
          alt=""
          draggable={false}
          style={{ width: photo.width, height: photo.height, maxWidth: 'none', transformOrigin: '0 0', transform: `translate(${place.x}px, ${place.y}px) scale(${place.scale})`, opacity: layout === 'over' ? cover : 1 }}
          className="pointer-events-none absolute left-0 top-0"
        />
      )}
      {photo && place && (
        <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full">
          {LINES[view].map((line) => {
            const d = line.filter((id) => marked[id]).map((id) => at(marked[id]).map((value) => value.toFixed(1)).join(','));
            return d.length > 1 && <polyline key={line.join()} points={d.join(' ')} fill="none" stroke="#fff" strokeOpacity={0.38} strokeWidth={1} />;
          })}
          {points.map(({ id }) => {
            const spot = marked[id] ?? own[id];
            if (!spot) return null;
            const [x, y] = at(spot);
            const lit = id === named;
            if (!marked[id]) return <circle key={id} cx={x} cy={y} r={lit ? 4.5 : 3} fill="none" stroke={lit ? '#f08a3c' : '#fff'} strokeOpacity={lit ? 1 : 0.4} strokeDasharray="2 2" />;
            return (
              <g key={id}>
                <circle cx={x} cy={y} r={lit ? 5.5 : 3.6} fill="#000" fillOpacity={0.45} />
                <circle cx={x} cy={y} r={lit ? 4 : 2.4} fill={lit ? '#f08a3c' : '#fff'} />
              </g>
            );
          })}
          {task?.kind === 'place' && task.spots.map((spot, index) => {
            const [x, y] = at(spot);
            // Clicked places are told apart by when they were clicked.
            return <circle key={index} cx={x} cy={y} r={4} fill="#f08a3c" stroke="#000" strokeOpacity={0.5} />;
          })}
        </svg>
      )}

      {glass && photo && (
        <div aria-hidden style={{ width: GLASS, height: GLASS }} className={`pointer-events-none absolute top-11 overflow-hidden rounded-full border-2 border-white/80 bg-ground shadow-lg ${at(glass.spot)[0] > (size?.width ?? 0) / 2 ? 'left-3' : 'right-3'}`}>
          <img src={photo.url} alt="" draggable={false} style={{ width: photo.width, height: photo.height, maxWidth: 'none', transformOrigin: '0 0', transform: `translate(${GLASS / 2 - 2 - glass.spot[0] * glass.scale}px, ${GLASS / 2 - 2 - glass.spot[1] * glass.scale}px) scale(${glass.scale})` }} className="absolute left-0 top-0" />
          <svg className="absolute inset-0 h-full w-full"><path d={`M${GLASS / 2 - 2} ${GLASS / 2 - 14}v8m0 8v8m-12 -12h8m8 0h8`} stroke="#f08a3c" strokeWidth={1.5} fill="none" /></svg>
        </div>
      )}

      {!photo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
          <ImageIcon size={28} className="text-ink-3" />
          <p className="max-w-60 text-xs leading-5 text-ink-2">{view === 'front' ? 'Drop a photo of a face here, seen from the front, or choose one.' : 'Drop a photo of the same person here, seen from the side.'}</p>
          <PhotoChooser label="Choose a photo" onFile={(file) => work.open(file, view)} />
        </div>
      )}

      {photo && (
        <div data-over-photo className="absolute left-2 top-2 flex items-center gap-0.5 rounded bg-ground/80 p-0.5">
          <IconButton label="Undo" shortcut="Ctrl+Z" disabled={!work.canUndo} onClick={work.undo}><UndoIcon size={14} /></IconButton>
          <IconButton label="Redo" shortcut="Ctrl+Y" disabled={!work.canRedo} onClick={work.redo}><RedoIcon size={14} /></IconButton>
          <IconButton label="Frame the face" onClick={frame}><FrameIcon size={14} /></IconButton>
          {layout === 'beside' && <IconButton label="See the character as the photo sees the person" active={linked} onClick={onLink}><LinkIcon size={14} /></IconButton>}
          <span className="mx-0.5 h-4 w-px bg-line" />
          <Segmented label="Compare" value={layout} onChange={onLayout} options={LAYOUTS} className="!bg-transparent" />
          {layout === 'over' && (
            <label className="flex items-center gap-1.5 pl-1 pr-1.5" title="How much of the photo and of the character there is">
              <CompareIcon size={13} className="text-ink-3" />
              <input type="range" min={0} max={1} step={0.01} value={cover} aria-label="How much of the photo there is" onChange={(event) => onCover(Number(event.target.value))} className="h-4 w-24" />
            </label>
          )}
        </div>
      )}

      {photo && (asked || label || work.finding) && (
        <p role="status" className={`pointer-events-none absolute left-1/2 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded text-ink ${asked || work.finding ? 'top-12 border border-accent bg-ground px-3 py-1.5 text-xs' : 'bottom-3 bg-ground/85 px-2.5 py-1 text-2xs'}`}>
          {work.finding && <Spinner className="text-accent" />}
          {work.finding ? 'Looking for the face' : asked ?? (named && !marked[named] ? `${label}: left out, click to put it back` : label)}
        </p>
      )}
    </div>
  );
};

/** A button to choose a photo's file with. */
export const PhotoChooser: React.FC<{ label: string; onFile: (file: File) => void; size?: 'sm' | 'md' }> = ({ label, onFile, size = 'md' }) => {
  const input = useRef<HTMLInputElement>(null);
  return (
    <span data-over-photo>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(event) => {
          const [file] = event.target.files ?? [];
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
      <Button size={size} icon={<ImageIcon size={13} />} onClick={() => input.current?.click()}>{label}</Button>
    </span>
  );
};
