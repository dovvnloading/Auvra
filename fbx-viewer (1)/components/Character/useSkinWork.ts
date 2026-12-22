import { useCallback, useEffect, useRef, useState } from 'react';
import { designOf } from '../../utils/character/designs';
import { substanceOf, type MarkLayer, type SubstanceId } from '../../utils/character/skinMarks';
import type { Brush, HeldDesign } from './MarksByHand';

/** What the Skin page is on: painting, tattoos and other designs, or what is all over the skin. */
export type SkinTab = 'paint' | 'designs' | 'over';

type Tip = Pick<Brush, 'size' | 'soft' | 'flow' | 'colour'>;

/** Kept while the page is closed. Each thing to paint with keeps a brush of its own. */
const kept: { tab: SkinTab; kind: SubstanceId; both: boolean; tips: Partial<Record<SubstanceId, Tip>> } = { tab: 'designs', kind: 'paint', both: false, tips: {} };

const tipOf = (kind: SubstanceId): Tip => {
  const { size, soft, flow, colour } = substanceOf(kind);
  return kept.tips[kind] ?? { size, soft, flow, colour: colour ?? '#000000' };
};
const brushOf = (kind: SubstanceId): Brush => ({ kind, ...tipOf(kind), rub: false, both: kept.both });

let steps = 0;

/** The work on a character's skin: what the pointer does there, and the layer picked. */
export const useSkinWork = (marks: readonly MarkLayer[], onChange: (marks: readonly MarkLayer[], what: string) => void, sitting: number) => {
  const [tab, setTabNow] = useState<SkinTab>(kept.tab);
  const [brush, setBrushNow] = useState<Brush>(() => brushOf(kept.kind));
  const [held, setHeld] = useState<HeldDesign | null>(null);
  const [pickedAt, setPicked] = useState<number | null>(null);
  const picked = pickedAt !== null && pickedAt < marks.length ? pickedAt : null;
  useEffect(() => {
    setPicked(null);
    setHeld(null);
  }, [sitting]);

  const setTab = (next: SkinTab) => {
    kept.tab = next;
    setTabNow(next);
    if (next !== 'designs') setHeld(null);
    // A brush cannot go on with a tattoo.
    if (next === 'paint' && picked !== null && marks[picked].placed) setPicked(null);
  };

  const setBrush = (change: Partial<Brush>) => {
    if (change.kind && change.kind !== brush.kind) {
      kept.kind = change.kind;
      setBrushNow({ ...brushOf(change.kind), ...change });
      // What is painted next is of something else, so it goes on a layer of its own.
      if (picked !== null && marks[picked].kind !== change.kind) setPicked(null);
      return;
    }
    if (change.rub && (picked === null || marks[picked].placed)) {
      // Rubbing out needs something to rub out: the topmost painted, of the same if there is one.
      const painted = marks.flatMap((layer, at) => (layer.placed || layer.hidden ? [] : [at])).reverse();
      const on = painted.find((at) => marks[at].kind === brush.kind) ?? painted[0];
      if (on === undefined) return;
      setPicked(on);
      if (marks[on].kind !== brush.kind) {
        setBrushNow({ ...brushOf(marks[on].kind), size: brush.size, rub: true });
        return;
      }
    }
    const next = { ...brush, ...change };
    kept.both = next.both;
    kept.tips[next.kind] = { size: next.size, soft: next.soft, flow: next.flow, colour: next.colour };
    setBrushNow(next);
  };

  const pick = (at: number | null) => {
    setPicked(at);
    if (at === null || !marks[at]) return;
    const { placed, kind } = marks[at];
    if (placed) {
      setHeld(null);
      if (tab !== 'designs') setTab('designs');
    } else {
      kept.tab = 'paint';
      setTabNow('paint');
      setHeld(null);
      if (kind !== brush.kind) {
        kept.kind = kind;
        setBrushNow(brushOf(kind));
      }
    }
  };

  const hold = (next: HeldDesign | null) => {
    setHeld(next);
    if (next) setPicked(null);
  };

  const latest = useRef(onChange);
  latest.current = onChange;
  /** Puts marks on the character; ones given the same `what` close together are one step to undo. */
  const change = useCallback((next: readonly MarkLayer[], at: number | null, what?: string) => {
    steps += 1;
    latest.current(next, `marks ${what ?? steps}`);
    setPicked(at);
  }, []);

  return { marks, tab, setTab, brush, setBrush, held, hold, picked, pick, change };
};
export type SkinWork = ReturnType<typeof useSkinWork>;

/** What a layer is called: what it was named, or what it is. */
export const layerName = ({ name, kind, placed }: MarkLayer): string => {
  if (name) return name;
  if (!placed) return substanceOf(kind).label;
  if (placed.design === 'text') return placed.words.trim() ? `“${placed.words.trim()}”` : 'Words';
  return placed.design === 'own' ? 'Your picture' : designOf(placed.design)?.label ?? 'A design this version does not have';
};
