import React, { useState } from 'react';
import type { CharacterKit } from '../../utils/character/kit';
import type { CharacterRecipe } from '../../utils/character/recipe';
import { SCULPT_SIZES, blendSculpts, evenSculpt, sculptSkin, type SculptBrush, type SculptBrushId } from '../../utils/character/sculpt';
import { Button, Section, Segmented } from '../UI/kit';
import { SettingRow } from './controls';

/** What each brush does, drawn as skin seen from the side: before, after, and which way it goes. */
interface BrushWords { id: SculptBrushId; label: string; hint: string; before: string; after: string; ways: string; turned?: readonly [string, string] }
const BRUSHES: readonly BrushWords[] = [
  { id: 'pull', label: 'Pull', hint: 'Takes hold of the skin and pulls it along with the pointer', before: 'M4 30C16 30 18 21 24 21S36 30 52 30', after: 'M4 30C20 30 22 26 28 14C32 6 39 8 37 15C35 22 40 30 52 30', ways: 'M26 18L34 10M34 10H29.5M34 10V14.5' },
  { id: 'swell', label: 'Swell', hint: 'Raises the skin outwards, or sinks it in', before: 'M4 30C16 30 18 25 28 25S40 30 52 30', after: 'M4 30C12 30 12 12 28 12S44 30 52 30', ways: 'M28 22V16M28 16L25.5 18.5M28 16L30.5 18.5', turned: ['Out', 'In'] },
  { id: 'crease', label: 'Crease', hint: 'Cuts a fold into the skin, or draws up a sharp edge', before: 'M4 16C16 14 40 14 52 16', after: 'M4 16C14 14.5 23 14 26 24C27 28 29 28 30 24C33 14 42 14.5 52 16', ways: 'M28 5V12M28 12L25.5 9.5M28 12L30.5 9.5', turned: ['Fold', 'Edge'] },
  { id: 'smooth', label: 'Smooth', hint: 'Evens out bumps and dents. Shift does it with any brush.', before: 'M4 24C8 10 12 32 17 20S25 12 29 22S36 32 40 18S48 14 52 22', after: 'M4 21C16 19 40 19 52 21', ways: '' },
  { id: 'flatten', label: 'Flatten', hint: 'Levels what stands out and fills what lies deep', before: 'M4 30C12 30 14 9 28 9S44 30 52 30', after: 'M4 30C11 30 12 19 18 19H38C44 19 45 30 52 30', ways: 'M28 8V15M28 15L25.5 12.5M28 15L30.5 12.5' },
  { id: 'pinch', label: 'Pinch', hint: 'Draws the skin together to a sharper line, or spreads it', before: 'M4 30C14 30 16 14 28 14S42 30 52 30', after: 'M4 30C22 30 25 25 28 10C31 25 34 30 52 30', ways: 'M9 18H16M16 18L13.5 15.5M16 18L13.5 20.5M47 18H40M40 18L42.5 15.5M40 18L42.5 20.5', turned: ['Together', 'Apart'] },
  { id: 'restore', label: 'Put back', hint: 'Takes what was sculpted away again, a little at a time', before: 'M4 30C16 30 18 8 27 12S36 30 52 30', after: 'M4 30C16 28 40 28 52 30', ways: 'M24 16V24M24 24L21.5 21.5M24 24L26.5 21.5' },
];
const brushWords = (id: SculptBrushId): BrushWords => BRUSHES.find((brush) => brush.id === id)!;

const FIRST: SculptBrush = { kind: 'pull', size: 18, strength: 0.5, turned: false, both: true };
/** Kept while the page is closed. */
let kept = FIRST;

export const useSculptBrush = (): [SculptBrush, (change: Partial<SculptBrush>) => void] => {
  const [brush, setBrush] = useState(kept);
  return [brush, (change) => {
    const next = { ...kept, ...change };
    // Only some brushes can be turned round.
    kept = { ...next, turned: next.turned && Boolean(brushWords(next.kind).turned) };
    setBrush(kept);
  }];
};

export interface SculptSettingsProps {
  kit: CharacterKit;
  recipe: CharacterRecipe;
  onChange: (recipe: CharacterRecipe, what?: string) => void;
  brush: SculptBrush;
  onBrush: (change: Partial<SculptBrush>) => void;
}

/** The brush that sculpts the character, and what can be done to all that has been sculpted. */
export const SculptSettings: React.FC<SculptSettingsProps> = ({ kit, recipe, onChange, brush, onBrush }) => {
  const { sculpt } = recipe;
  const { turned } = brushWords(brush.kind);
  const change = (next: string | null, what: string) => onChange({ ...recipe, sculpt: next }, `sculpt ${what}`);
  const even = (from: -1 | 0 | 1, what: string) => change(evenSculpt(kit, sculptSkin(kit), sculpt, from), what);
  return (
    <>
      <Section title="Brush">
        <div role="group" aria-label="Brush" className="grid grid-cols-4 gap-1">
          {BRUSHES.map(({ id, label, hint, before, after, ways }) => {
            const chosen = id === brush.kind;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={chosen}
                title={hint}
                onClick={() => onBrush({ kind: id, turned: false })}
                className={`flex min-w-0 flex-col items-center gap-1 rounded p-1 transition-colors duration-75 ${chosen ? 'bg-accent/15 text-ink' : 'text-ink-2 hover:bg-white/5 hover:text-ink'}`}
              >
                <span className={`flex w-full items-center justify-center rounded-sm bg-well ${chosen ? 'ring-1 ring-accent' : ''}`}>
                  <svg viewBox="0 0 56 38" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-auto w-full max-w-24">
                    <path d={before} stroke="currentColor" strokeOpacity={0.35} strokeWidth={1.25} strokeDasharray="2 2.5" />
                    <path d={after} stroke="currentColor" strokeWidth={1.75} />
                    <path d={ways} stroke="#f08a3c" strokeWidth={1.5} />
                  </svg>
                </span>
                <span className="truncate text-2xs leading-4">{label}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 min-h-8 text-2xs leading-4 text-ink-3">{brushWords(brush.kind).hint}{brushWords(brush.kind).hint.endsWith('.') ? '' : '.'}</p>
        <div className="mt-1 flex items-center gap-2">
          <Segmented label="Sides" value={brush.both ? 'both' : 'one'} onChange={(sides) => onBrush({ both: sides === 'both' })} options={[{ value: 'both', label: 'Both sides', hint: 'Does the same on the other side of the body' }, { value: 'one', label: 'One side', hint: 'Only where the brush is' }]} />
          {turned && <Segmented label="Way" value={brush.turned ? 'in' : 'out'} onChange={(way) => onBrush({ turned: way === 'in' })} options={[{ value: 'out', label: turned[0] }, { value: 'in', label: turned[1], hint: 'X turns the brush round, and Ctrl does while it is held' }]} />}
        </div>
        <div className="mt-2 space-y-2">
          <SettingRow
            label="Size"
            hint="[ and ] make it smaller and larger"
            value={Math.log(brush.size)}
            min={Math.log(SCULPT_SIZES.min)}
            max={Math.log(SCULPT_SIZES.max)}
            step={0.005}
            shown={`${brush.size < 10 ? Math.round(brush.size * 10) / 10 : Math.round(brush.size)} mm`}
            changed={Math.abs(brush.size / FIRST.size - 1) > 0.01}
            onChange={(next) => { const size = Math.exp(next); onBrush({ size: size < 10 ? Math.round(size * 10) / 10 : Math.round(size) }); }}
            onReset={() => onBrush({ size: FIRST.size })}
          />
          <SettingRow
            label="Strength"
            value={brush.strength}
            min={0.05}
            max={1}
            shown={`${Math.round(brush.strength * 100)}%`}
            changed={brush.strength !== FIRST.strength}
            disabled={brush.kind === 'pull'}
            hint={brush.kind === 'pull' ? 'What is pulled goes as far as the pointer does' : undefined}
            onChange={(strength) => onBrush({ strength })}
            onReset={() => onBrush({ strength: FIRST.strength })}
          />
        </div>
      </Section>
      <Section title="All that is sculpted">
        <div className="grid grid-cols-3 gap-1.5">
          <Button size="sm" disabled={!sculpt} title="Makes the character's right side as their left is" onClick={() => even(1, 'left')}>Copy left side</Button>
          <Button size="sm" disabled={!sculpt} title="Makes the character's left side as their right is" onClick={() => even(-1, 'right')}>Copy right side</Button>
          <Button size="sm" disabled={!sculpt} title="Makes both sides alike, halfway between the two" onClick={() => even(0, 'even')}>Even out</Button>
          <Button size="sm" disabled={!sculpt} onClick={() => change(blendSculpts(kit, sculpt, null, 1, 'face'), 'clear head')}>Clear the head</Button>
          <Button size="sm" disabled={!sculpt} onClick={() => change(blendSculpts(kit, sculpt, null, 1, 'body'), 'clear body')}>Clear the body</Button>
          <Button size="sm" disabled={!sculpt} onClick={() => change(null, 'clear')}>Clear all</Button>
        </div>
        <p className="mt-2 text-2xs leading-4 text-ink-3">Sculpting lies over the settings of the Body and Face pages: those still work, and clothes, hair, teeth and movements follow the new shape.</p>
      </Section>
    </>
  );
};
