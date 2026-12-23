import React, { useId } from 'react';
import { BEAD_FINISHES, BEAD_SETS, BEAD_SHAPES, CUFF_KINDS, CUFF_METALS, MOST_BEADS, MOST_BEAD_COLOURS, NO_BEADS, sameBeads, type HairBeads } from '../../utils/character/hairBeads';
import { FINISHES } from '../../utils/character/piercings';
import type { CharacterRecipe } from '../../utils/character/recipe';
import { ColourField } from '../UI/ColourPicker';
import { CrossIcon, PlusIcon } from '../UI/Icons';
import { IconButton, Section, Segmented } from '../UI/kit';
import { SettingRow, Swatches } from './controls';

/** What is worn in braids, twists and locs: beads on their ends, metal along them, and shells. */

const METALS = CUFF_METALS.map(({ hex, label }) => ({ hex, label }));
/** What a colour that is added starts as, by how many there are already. */
const MORE_COLOURS = ['#e9dfd0', '#c9963f', '#8a2f2a', '#2f5d8a'] as const;

const choices = <Id extends string>(list: readonly { id: Id; label: string }[]) => list.map(({ id, label }) => ({ value: id, label }));
const [SHAPES, FINISH_CHOICES, KINDS] = [choices(BEAD_SHAPES), choices(BEAD_FINISHES), choices(CUFF_KINDS)];
const ORDERS = [{ value: 'turns', label: 'In order' }, { value: 'mixed', label: 'Mixed' }] as const;

const ofBraids = (share: number): string => (share <= 0 ? 'None' : share < 0.2 ? 'A few' : share < 0.45 ? 'Some' : share < 0.7 ? 'About half' : share < 0.97 ? 'Most' : 'All');
const sizeWords = (size: number): string => (size < 0.2 ? 'Small' : size < 0.6 ? 'Medium' : size < 0.85 ? 'Large' : 'Very large');

/** The strand drawings below: across each, where a braid hangs, and how low. */
const [WIDE, HIGH] = [96, 52];
const BRAIDS = [{ x: 14, end: 44 }, { x: 31, end: 49 }, { x: 48, end: 46 }, { x: 65, end: 50 }, { x: 82, end: 45 }] as const;

/** Some braids with a set of beads in them, on hair of a colour. */
const BeadDrawing: React.FC<{ worn: HairBeads; hair: string }> = ({ worn, hair }) => {
  const id = useId();
  const metal = FINISHES.find((finish) => finish.id === worn.metal)?.hex ?? '#fbcb70';
  const [wide, high] = { round: [4.9, 6.6], barrel: [4.9, 7], long: [3.9, 11], disc: [5.6, 3.6] }[worn.shape];
  const takes = (share: number, order: readonly number[]) => new Set(order.slice(0, share > 0 ? Math.max(1, Math.round(share * order.length)) : 0));
  const [beaded, cuffed, shelled] = [takes(worn.beads ? worn.share : 0, [1, 3, 0, 4, 2]), takes(worn.cuffs, [2, 0, 3, 1, 4]), takes(worn.shells, [4, 1, 2, 0, 3])];
  return (
    <svg viewBox={`0 0 ${WIDE} ${HIGH}`} aria-hidden className="block w-full">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#000" stopOpacity="0.35" />
          <stop offset="35%" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="60%" stopColor="#fff" stopOpacity="0" />
          <stop offset="100%" stopColor="#000" stopOpacity="0.45" />
        </linearGradient>
      </defs>
      <rect width={WIDE} height={HIGH} fill="#4a4d54" />
      {BRAIDS.map(({ x, end }, braid) => {
        const count = beaded.has(braid) ? worn.beads : 0;
        const lifted = 8 + ((braid * 13) % 9);
        return (
          <g key={x}>
            <rect x={x - 3.4} y={-2} width={6.8} height={end + 2} rx={2.6} fill={hair} />
            {/* Its strands, crossing. */}
            {Array.from({ length: Math.ceil(end / 4.4) }, (_, at) => (
              <path key={at} d={`M${x - 3.2} ${at * 4.4 - 1.6}L${x} ${at * 4.4 + 1.6}L${x + 3.2} ${at * 4.4 - 1.6}`} fill="none" stroke="#fff" strokeOpacity="0.2" strokeWidth="0.9" />
            ))}
            {cuffed.has(braid) && (worn.cuff === 'ring'
              ? <circle cx={x} cy={lifted + 5} r={4.6} fill="none" stroke={metal} strokeWidth="1.3" />
              : worn.cuff === 'coil'
                ? [0, 2.3, 4.6].map((down) => <line key={down} x1={x - 4.2} y1={lifted + down + 0.7} x2={x + 4.2} y2={lifted + down - 0.7} stroke={metal} strokeWidth="1.4" strokeLinecap="round" />)
                : <g><rect x={x - 4.4} y={lifted} width={8.8} height={6.2} rx={1} fill={metal} /><rect x={x - 4.4} y={lifted} width={8.8} height={6.2} rx={1} fill={`url(#${id})`} /></g>)}
            {shelled.has(braid) && (
              <g>
                <ellipse cx={x} cy={16} rx={4.6} ry={6.6} fill="#f3e9d8" />
                <path d={`M${x} 11.2V20.8`} stroke="#5a3a28" strokeWidth="1.7" strokeLinecap="round" strokeDasharray="1.1 0.7" />
              </g>
            )}
            {Array.from({ length: count }, (_, bead) => {
              const y = end - 2.5 - (count - bead) * (high + 0.5);
              const place = { x: x - wide, y, width: wide * 2, height: high, rx: worn.shape === 'round' ? high / 2 : 1.8 };
              return <g key={bead}><rect {...place} fill={worn.colours[(worn.mixed ? bead + braid : bead) % worn.colours.length]} /><rect {...place} fill={`url(#${id})`} /></g>;
            })}
          </g>
        );
      })}
    </svg>
  );
};

/** A choice with its name before it. */
const Labelled: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex min-h-7 items-center gap-2">
    <span className="w-14 shrink-0 text-xs text-ink-2">{label}</span>
    {children}
  </div>
);

export const BeadSettings: React.FC<{ recipe: CharacterRecipe; onChange: (recipe: CharacterRecipe) => void }> = ({ recipe, onChange }) => {
  const { hairBeads: worn, hairColour } = recipe;
  const set = (changes: Partial<HairBeads>) => onChange({ ...recipe, hairBeads: { ...worn, ...changes } });
  const sets = BEAD_SETS.map(({ id, label, of }) => ({ id, label, look: { ...NO_BEADS, ...of } }));
  const { colours } = worn;
  return (
    <Section title="Beads and cuffs">
      <div role="group" aria-label="Sets of beads" className="grid grid-cols-3 gap-1.5">
        {sets.map(({ id, label, look }) => {
          const chosen = sameBeads(look, worn);
          return (
            <button key={id} type="button" aria-pressed={chosen} onClick={() => !chosen && onChange({ ...recipe, hairBeads: look })} className={`overflow-hidden rounded bg-well text-left transition-shadow duration-75 ${chosen ? 'ring-2 ring-accent' : 'ring-1 ring-line hover:ring-gray-600'}`}>
              <BeadDrawing worn={look} hair={hairColour} />
              <span className={`block truncate px-1.5 py-1 text-2xs ${chosen ? 'text-accent' : 'text-ink-2'}`} title={label}>{label}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-3 space-y-2">
        <SettingRow label="Beads on the ends" hint="How many are threaded on each one that has them" value={worn.beads} min={0} max={MOST_BEADS} step={1} shown={worn.beads ? String(worn.beads) : 'None'} changed={worn.beads > 0} onChange={(beads) => set({ beads, share: worn.share || 1 })} onReset={() => set({ beads: 0 })} />
        {worn.beads > 0 && (
          <>
            <SettingRow label="Which have them" value={worn.share} min={0.1} max={1} shown={ofBraids(worn.share)} changed={worn.share !== NO_BEADS.share} onChange={(share) => set({ share })} onReset={() => set({ share: NO_BEADS.share })} />
            <SettingRow label="Bead size" value={worn.size} min={0} max={1} shown={sizeWords(worn.size)} changed={worn.size !== NO_BEADS.size} onChange={(size) => set({ size })} onReset={() => set({ size: NO_BEADS.size })} />
            <Labelled label="Shape"><Segmented label="Bead shape" options={SHAPES} value={worn.shape} onChange={(shape) => set({ shape })} /></Labelled>
            <Labelled label="Made of"><Segmented label="What beads are made of" options={FINISH_CHOICES} value={worn.finish} onChange={(finish) => set({ finish })} /></Labelled>
            <Labelled label="Colours"><div role="group" aria-label="Bead colours" className="flex flex-wrap items-center gap-1.5">
              {colours.map((colour, at) => (
                <span key={at} className="flex items-center">
                  <ColourField value={colour} onChange={(picked) => set({ colours: colours.map((one, place) => (place === at ? picked.toLowerCase() : one)) })} label={`Bead colour ${at + 1}`} className="h-7 w-7" />
                  {colours.length > 1 && <IconButton label={`Take away bead colour ${at + 1}`} onClick={() => set({ colours: colours.filter((_, place) => place !== at) })}><CrossIcon size={12} /></IconButton>}
                </span>
              ))}
              {colours.length < MOST_BEAD_COLOURS && <IconButton label="Add a bead colour" onClick={() => set({ colours: [...colours, MORE_COLOURS.find((hex) => !colours.includes(hex)) ?? MORE_COLOURS[0]] })}><PlusIcon size={14} /></IconButton>}
            </div></Labelled>
            {colours.length > 1 && <Labelled label="Order"><Segmented label="Order of the colours" options={ORDERS} value={worn.mixed ? 'mixed' : 'turns'} onChange={(order) => set({ mixed: order === 'mixed' })} /></Labelled>}
          </>
        )}
        <SettingRow label="Metal cuffs" hint="Here and there along them" value={worn.cuffs} min={0} max={1} shown={ofBraids(worn.cuffs)} changed={worn.cuffs > 0} onChange={(cuffs) => set({ cuffs })} onReset={() => set({ cuffs: 0 })} />
        {worn.cuffs > 0 && (
          <>
            <Labelled label="Kind"><Segmented label="Kind of cuff" options={KINDS} value={worn.cuff} onChange={(cuff) => set({ cuff })} /></Labelled>
            <Labelled label="Metal"><Swatches fixed label="Metal" colours={METALS} value={CUFF_METALS.find(({ id }) => id === worn.metal)?.hex ?? null} onChange={(hex) => set({ metal: CUFF_METALS.find((metal) => metal.hex === hex)?.id ?? worn.metal })} /></Labelled>
          </>
        )}
        <SettingRow label="Cowrie shells" value={worn.shells} min={0} max={1} shown={ofBraids(worn.shells)} changed={worn.shells > 0} onChange={(shells) => set({ shells })} onReset={() => set({ shells: 0 })} />
      </div>
    </Section>
  );
};
