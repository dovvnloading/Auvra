import React, { useEffect, useState } from 'react';
import type { CharacterRecipe } from '../../utils/character/recipe';
import {
  BAND_COLOURS, GEM_COLOURS, GEM_CUTS, GUM_COLOURS, MOST_SEED, PLAIN_TEETH, TEETH, TEETH_SETS, TOOTH_COLOURS, TOOTH_STANDS, TOOTH_WORK,
  changedTeeth, leastOf, withCare, type Gem, type TeethAmount, type TeethLook, type ToothCare, type ToothId, type ToothStand, type ToothWork,
} from '../../utils/character/teeth';
import { DiceIcon, ResetIcon } from '../UI/Icons';
import { Button, IconButton, Section, Segmented, TextInput } from '../UI/kit';
import { ItemPicker, SettingRow, Swatches } from './controls';
import { ToothChart, type PickHow } from './ToothChart';
import { ToothPicture } from './ToothDrawing';

/** Teeth picked together at a click. */
const RUNS: readonly { label: string; hint: string; has: (tooth: typeof TEETH[number]) => boolean }[] = [
  { label: 'All', hint: 'Every tooth', has: () => true },
  { label: 'Upper', hint: 'The upper row', has: ({ upper }) => upper },
  { label: 'Lower', hint: 'The lower row', has: ({ upper }) => !upper },
  { label: 'Front', hint: 'The six front teeth of each row', has: ({ number }) => number <= 3 },
  { label: 'Canines', hint: 'The four pointed teeth', has: ({ number }) => number === 3 },
  { label: 'Back', hint: 'The teeth that chew', has: ({ number }) => number > 3 },
];

const AMOUNT_WORDS: Record<TeethAmount, { label: string; hint: string }> = {
  crooked: { label: 'Crooked', hint: 'Teeth turn, lean and crowd, each its own way' },
  gaps: { label: 'Gaps', hint: 'Room between the teeth' },
  frontGap: { label: 'Front gap', hint: 'The gap between the two upper front teeth' },
  worn: { label: 'Worn down', hint: 'Edges and points ground away' },
  canines: { label: 'Pointed canines', hint: 'A little longer and sharper, as some people have them' },
  fangs: { label: 'Fangs', hint: 'Upper canines drawn out to long points' },
  sharp: { label: 'All pointed', hint: 'Every tooth filed to a point, as a shark has them' },
  stains: { label: 'Stains', hint: 'Yellow and brown, most of all by the gums' },
  size: { label: 'Size', hint: 'Smaller or bigger teeth' },
  corners: { label: 'Shape', hint: 'Square teeth with sharp corners, or round ones' },
  bite: { label: 'Bite', hint: 'The lower teeth in front of the upper ones, or the upper ones far forward' },
  receding: { label: 'Receding', hint: 'Gums drawn back, so the teeth look longer and their roots show' },
  sore: { label: 'Sore', hint: 'Red, swollen edges round the teeth' },
};
const AMOUNT_ORDER: readonly TeethAmount[] = ['size', 'corners', 'bite', 'crooked', 'gaps', 'frontGap', 'canines', 'fangs', 'sharp', 'worn', 'stains'];
const GUM_AMOUNTS: readonly TeethAmount[] = ['receding', 'sore'];

/** What the two ends of a setting that goes both ways are called: below nothing, and above it. */
const AMOUNT_ENDS: Partial<Record<TeethAmount, readonly [string, string]>> = {
  size: ['smaller', 'bigger'],
  corners: ['squarer', 'rounder'],
  bite: ['underbite', 'overbite'],
};
const STAND_WORDS: Record<ToothStand, { label: string; hint: string; ends: readonly [string, string] }> = {
  turn: { label: 'Turn', hint: 'Turned where it stands', ends: ['right', 'left'] },
  tilt: { label: 'Lean', hint: 'Leaning to one side', ends: ['right', 'left'] },
  forward: { label: 'Forward', hint: 'Out of the row, towards the lips or the tongue', ends: ['back', 'forward'] },
  longer: { label: 'Length', hint: 'Shorter or longer than it grew', ends: ['shorter', 'longer'] },
  wider: { label: 'Width', hint: 'Narrower or wider than it grew', ends: ['narrower', 'wider'] },
};

/** How crooked teeth are made when another way for them to stand is asked for and there is nothing yet to differ. */
const SOMEWHAT_CROOKED = 0.35;

const percent = (value: number): string => (value ? `${Math.round(value * 100)}%` : 'None');
const bothWays = (value: number, [less, more]: readonly [string, string]): string => {
  const much = Math.round(Math.abs(value) * 100);
  return much ? `${much}% ${value < 0 ? less : more}` : 'As grown';
};
const amountShown = (key: TeethAmount, value: number): string => {
  const ends = AMOUNT_ENDS[key];
  return ends ? bothWays(value, ends) : percent(value);
};

/** The one value all the picked teeth share, or undefined if they differ. */
const shared = <T,>(values: readonly T[]): T | undefined => (values.every((value) => value === values[0]) ? values[0] : undefined);

const workLabel = (work: ToothWork | null): string | null => TOOTH_WORK.find(({ id }) => id === work)?.label ?? null;
const gemLabel = (gem: Gem | null | undefined): string | null => {
  if (!gem) return null;
  const colour = GEM_COLOURS.find(({ hex }) => hex === gem.colour)?.label ?? 'Stone';
  return gem.cut === 'studded' ? `studded, ${colour.toLowerCase()}` : `${colour.toLowerCase()}, ${GEM_CUTS.find(({ id }) => id === gem.cut)!.label.toLowerCase()}`;
};
const careWords = (care: ToothCare | undefined): string => {
  const words = [workLabel(care?.work ?? null), gemLabel(care?.gem), care?.colour && 'own colour', care?.stand && 'moved'].filter(Boolean).join(', ');
  return words ? words[0].toUpperCase() + words.slice(1) : 'Natural';
};

type Shown = 'whole' | 'picked';

export interface DentalSettingsProps {
  recipe: CharacterRecipe;
  onChange: (recipe: CharacterRecipe) => void;
  picked: ReadonlySet<ToothId>;
  onPick: (ids: readonly ToothId[], how: PickHow) => void;
  over: ToothId | null;
  onOver: (id: ToothId | null) => void;
}

/** The character's teeth: how the whole mouth is, and the work done on single teeth picked on a chart. */
export const DentalSettings: React.FC<DentalSettingsProps> = ({ recipe, onChange, picked, onPick, over, onOver }) => {
  const [shown, setShown] = useState<Shown>('whole');
  // Picking a tooth is asking what can be done to it.
  useEffect(() => { if (picked.size) setShown('picked'); }, [picked]);

  const look = recipe.teeth;
  const setTeeth = (changes: Partial<TeethLook>) => onChange({ ...recipe, teeth: { ...look, ...changes } });
  const setCare = (change: Partial<ToothCare>) => onChange({ ...recipe, teeth: withCare(look, picked, change) });

  const cares = [...picked].map((id) => look.care[id]);
  const none = picked.size === 0;
  const work = shared(cares.map((care) => care?.work ?? null));
  const cut = shared(cares.map((care) => care?.gem?.cut ?? null));
  const stone = shared(cares.map((care) => care?.gem?.colour ?? null)) ?? null;
  const ownColour = shared(cares.map((care) => care?.colour ?? null)) ?? null;
  const allMissing = !none && cares.every((care) => care?.work === 'missing');

  /** A cut for each picked tooth, in the colour its stone has, or that the others have. */
  const setCut = (next: Gem['cut'] | null) => {
    const colour = stone ?? cares.find((care) => care?.gem)?.gem?.colour ?? GEM_COLOURS[0].hex;
    setCare({ gem: next && { cut: next, colour } });
  };
  const setStone = (colour: string) => {
    let teeth = look;
    for (const id of picked) if (look.care[id]?.work !== 'missing') teeth = withCare(teeth, [id], { gem: { cut: look.care[id]?.gem?.cut ?? 'round', colour } });
    onChange({ ...recipe, teeth });
  };

  /** Where the picked teeth stand one way: the middle of them, if they differ. */
  const standOf = (way: ToothStand): number => (none ? 0 : cares.reduce((sum, care) => sum + (care?.stand?.[way] ?? 0), 0) / cares.length);
  const setStand = (way: ToothStand, value: number) => {
    let teeth = look;
    for (const id of picked) teeth = withCare(teeth, [id], { stand: { ...look.care[id]?.stand, [way]: Math.abs(value) < 0.02 ? 0 : value } });
    onChange({ ...recipe, teeth });
  };

  const shuffle = () => {
    const varied = look.crooked > 0 || look.gaps > 0 || look.worn > 0 || Object.values(look.care).some((care) => care.work === 'chipped' || care.work === 'broken' || care.work === 'rotten');
    let seed = look.seed;
    while (seed === look.seed) seed = Math.floor(Math.random() * (MOST_SEED + 1));
    setTeeth(varied ? { seed } : { seed, crooked: SOMEWHAT_CROOKED });
  };

  const named = over ?? (picked.size === 1 ? [...picked][0] : null);
  const only = named ? TEETH.find(({ id }) => id === named) : null;
  const changed = changedTeeth(PLAIN_TEETH, look).length > 0;
  const plainPicked = cares.every((care) => !care);

  return (
    <>
      <Section title="Teeth" actions={changed && <IconButton label="All teeth as they grew" onClick={() => onChange({ ...recipe, teeth: { ...PLAIN_TEETH } })}><ResetIcon size={12} /></IconButton>}>
        <ToothChart look={look} picked={picked} onPick={onPick} over={over} onOver={onOver}>
          <div className="h-8 w-full">
            <p className="truncate text-xs text-ink">{only?.label ?? (none ? 'Pick teeth' : `${picked.size} teeth picked`)}</p>
            <p className="truncate text-2xs text-ink-3">{only ? careWords(look.care[only.id]) : none ? 'here or on the character' : 'Work goes on all of them'}</p>
          </div>
          <div role="group" aria-label="Pick" className="flex flex-wrap justify-center gap-1">
            {RUNS.map(({ label, hint, has }) => {
              const ids = TEETH.filter(has).map(({ id }) => id);
              const chosen = ids.length === picked.size && ids.every((id) => picked.has(id));
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={chosen}
                  title={hint}
                  onClick={(event) => onPick(chosen ? [] : ids, event.shiftKey || event.ctrlKey || event.metaKey ? 'add' : 'only')}
                  className={`h-6 rounded px-2 text-2xs transition-colors duration-75 ${chosen ? 'bg-accent/20 text-accent' : 'bg-well text-ink-2 hover:bg-white/5 hover:text-ink'}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </ToothChart>
        <p className="mt-1 text-center text-2xs leading-4 text-ink-3">Drag across teeth, or hold Shift, to pick several.</p>
      </Section>

      <div className="border-b border-line p-2">
        <Segmented
          label="What to change"
          value={shown}
          onChange={setShown}
          options={[
            { value: 'whole', label: 'Whole mouth', hint: 'Colour, crookedness, wear, gums and braces' },
            { value: 'picked', label: picked.size ? `Picked teeth (${picked.size})` : 'Picked teeth', hint: 'Caps, fillings, stones, and rotted, broken and missing teeth' },
          ]}
          className="!flex [&>button]:flex-1"
        />
      </div>

      {shown === 'picked' ? (
        <div className={none ? 'opacity-40' : undefined} title={none ? 'Pick one or more teeth first' : undefined}>
          <Section title="Work" actions={!none && !plainPicked && <IconButton label="Picked teeth as they grew" onClick={() => setCare({ work: null, gem: null, colour: undefined, stand: undefined })}><ResetIcon size={12} /></IconButton>}>
            <ItemPicker
              label="Work"
              columns={4}
              captions
              disabled={none}
              choices={[{ id: null, label: 'Natural' }, ...TOOTH_WORK].map(({ id, label }) => ({ id, label, picture: null, drawing: <ToothPicture colour={look.colour} gums={look.gums} work={id} /> }))}
              value={none || work === undefined ? '' : work}
              onChange={(id) => setCare({ work: id as ToothWork | null })}
            />
          </Section>
          <Section title="Stones" className={allMissing ? 'opacity-40' : ''}>
            <ItemPicker
              label="Stone"
              columns={4}
              captions
              disabled={none || allMissing}
              choices={[{ id: null, label: 'None' }, ...GEM_CUTS].map(({ id, label }) => ({ id, label, picture: null, drawing: id && <ToothPicture colour={look.colour} gums={look.gums} work={work ?? null} gem={{ cut: id, colour: stone ?? GEM_COLOURS[0].hex }} /> }))}
              value={none || cut === undefined ? '' : cut}
              onChange={(id) => setCut(id as Gem['cut'] | null)}
            />
            <div className="mt-2"><Swatches label="Stone colour" colours={GEM_COLOURS} value={stone} onChange={setStone} disabled={none || allMissing} /></div>
          </Section>
          <Section
            title="Place and size"
            className={allMissing ? 'opacity-40' : ''}
            actions={cares.some((care) => care?.stand) && <IconButton label="Back in the row" onClick={() => setCare({ stand: undefined })}><ResetIcon size={12} /></IconButton>}
          >
            <div className="space-y-2">
              {TOOTH_STANDS.map((way) => {
                const value = standOf(way);
                return (
                  <SettingRow
                    key={way}
                    label={STAND_WORDS[way].label}
                    hint={STAND_WORDS[way].hint}
                    value={value}
                    min={-1}
                    max={1}
                    shown={bothWays(value, STAND_WORDS[way].ends)}
                    changed={value !== 0}
                    disabled={none || allMissing}
                    onChange={(next) => setStand(way, next)}
                    onReset={() => setStand(way, 0)}
                  />
                );
              })}
            </div>
          </Section>
          <Section
            title="Colour of their own"
            className={allMissing ? 'opacity-40' : ''}
            actions={ownColour && <button type="button" onClick={() => setCare({ colour: undefined })} className="text-2xs text-ink-2 hover:text-ink">As the rest</button>}
          >
            <Swatches label="Colour of the picked teeth" colours={TOOTH_COLOURS} value={ownColour} onChange={(colour) => setCare({ colour })} disabled={none || allMissing} />
          </Section>
        </div>
      ) : (
        <>
          <Section title="Ready-made mouths">
            <div role="group" aria-label="Ready-made mouths" className="flex flex-wrap gap-1">
              {TEETH_SETS.map(({ id, label, hint, of }) => {
                const chosen = changedTeeth(of(look), look).length === 0;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={chosen}
                    title={hint}
                    onClick={() => onChange({ ...recipe, teeth: of(look) })}
                    className={`h-6 rounded px-2 text-2xs transition-colors duration-75 ${chosen ? 'bg-accent/20 text-accent' : 'bg-well text-ink-2 hover:bg-white/5 hover:text-ink'}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </Section>
          <Section title="Tooth colour">
            <Swatches label="Tooth colour" colours={TOOTH_COLOURS} value={look.colour} onChange={(colour) => setTeeth({ colour })} />
          </Section>
          <Section title="Shape and wear">
            <div className="space-y-2">
              {AMOUNT_ORDER.map((key) => (
                <SettingRow
                  key={key}
                  label={AMOUNT_WORDS[key].label}
                  hint={AMOUNT_WORDS[key].hint}
                  value={look[key]}
                  min={leastOf(key)}
                  max={1}
                  shown={amountShown(key, look[key])}
                  changed={look[key] !== PLAIN_TEETH[key]}
                  onChange={(value) => setTeeth({ [key]: value })}
                  onReset={() => setTeeth({ [key]: PLAIN_TEETH[key] })}
                />
              ))}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <label htmlFor="teeth-seed" className="text-2xs text-ink-2">Seed</label>
              <TextInput
                id="teeth-seed"
                inputMode="numeric"
                value={String(look.seed)}
                maxLength={String(MOST_SEED).length}
                onChange={(event) => setTeeth({ seed: Number(event.target.value.replace(/\D/g, '')) })}
                className="!w-16 tabular-nums"
              />
              <Button size="sm" icon={<DiceIcon size={12} />} onClick={shuffle}>Shuffle</Button>
            </div>
            <p className="mt-1.5 text-2xs leading-4 text-ink-3">Every seed is another way for these teeth to stand, wear and break.</p>
          </Section>
          <Section title="Gums">
            <Swatches label="Gum colour" colours={GUM_COLOURS} value={look.gums} onChange={(gums) => setTeeth({ gums })} />
            <div className="mt-3 space-y-2">
              {GUM_AMOUNTS.map((key) => (
                <SettingRow
                  key={key}
                  label={AMOUNT_WORDS[key].label}
                  hint={AMOUNT_WORDS[key].hint}
                  value={look[key]}
                  min={0}
                  max={1}
                  shown={percent(look[key])}
                  changed={look[key] !== 0}
                  onChange={(value) => setTeeth({ [key]: value })}
                  onReset={() => setTeeth({ [key]: 0 })}
                />
              ))}
            </div>
          </Section>
          <Section title="Braces" actions={look.braces && <button type="button" onClick={() => setTeeth({ braces: null })} className="text-2xs text-ink-2 hover:text-ink">Take off</button>}>
            <Swatches label="Colour of the bands" colours={BAND_COLOURS} value={look.braces} onChange={(braces) => setTeeth({ braces })} />
            {!look.braces && <p className="mt-1.5 text-2xs leading-4 text-ink-3">Pick a colour for the bands to put braces on.</p>}
          </Section>
        </>
      )}
    </>
  );
};
