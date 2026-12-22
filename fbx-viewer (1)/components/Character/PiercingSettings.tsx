import React from 'react';
import type { CharacterKit } from '../../utils/character/kit';
import {
  FINISHES, JEWELS, NO_PIERCINGS, PIERCING_AREAS, PIERCING_SETS, STONE_CUTS, areaOf, changedPiercings, hasStone, spotOf, usualPiercing, withPiercing,
  type JewelId, type Piercing, type PiercingAmount, type PiercingId, type StoneCut,
} from '../../utils/character/piercings';
import type { CharacterRecipe } from '../../utils/character/recipe';
import { GEM_COLOURS } from '../../utils/character/teeth';
import { clothesOver } from '../../utils/character/worn';
import { ResetIcon } from '../UI/Icons';
import { IconButton, Section, Segmented } from '../UI/kit';
import { ItemPicker, SettingRow, Swatches } from './controls';
import { JewelPicture } from './JewelDrawing';
import { PiercingChart } from './PiercingChart';
import type { PickHow } from './ToothChart';

/** Metals as colours to choose from. */
const METALS = FINISHES.map(({ hex, label }) => ({ hex, label }));

const percent = (value: number): string => `${Math.round(value * 100)}%`;
const healed = (fresh: number): string => (fresh < 0.02 ? 'Healed' : fresh < 0.35 ? 'Nearly healed' : fresh < 0.7 ? 'Healing' : fresh < 0.98 ? 'Sore' : 'Just pierced');

/** The one value all the picked places share, or undefined if they differ. */
const shared = <T,>(values: readonly T[]): T | undefined => (values.every((value) => value === values[0]) ? values[0] : undefined);

/** What is worn somewhere in a few words: "Gold ring", "Ruby in steel". */
const wornWords = (piercing: Piercing | undefined): string => {
  if (!piercing) return 'Not pierced';
  const { jewel, finish, stone } = piercing;
  if (jewel === 'empty') return 'An empty hole';
  const metal = FINISHES.find(({ id }) => id === finish)!.label;
  if (hasStone(jewel)) return `${GEM_COLOURS.find(({ hex }) => hex === stone)?.label ?? 'Stone'}${jewel === 'drop' ? ' drop' : ''} in ${metal.toLowerCase()}`;
  return `${metal} ${JEWELS.find(({ id }) => id === jewel)!.label.toLowerCase()}`;
};

export interface PiercingSettingsProps {
  kit: CharacterKit;
  recipe: CharacterRecipe;
  onChange: (recipe: CharacterRecipe) => void;
  picked: ReadonlySet<PiercingId>;
  onPick: (id: PiercingId, how: PickHow) => void;
  over: PiercingId | null;
  onOver: (id: PiercingId | null) => void;
  /** The place the view is on, whose part of the body the chart shows. */
  at: PiercingId;
  /** Turns the view to another part of the body, by its first place. */
  onLook: (id: PiercingId) => void;
  /** Whether picking a place picks the same one on the other side too. */
  both: boolean;
  onBoth: (both: boolean) => void;
}

/** The character's piercings: places picked on a chart, and what is worn in them. */
export const PiercingSettings: React.FC<PiercingSettingsProps> = ({ kit, recipe, onChange, picked, onPick, over, onOver, at, onLook, both, onBoth }) => {
  const worn = recipe.piercings;
  const area = areaOf(spotOf(at)!.site.region);
  const spots = [...picked].flatMap((id) => spotOf(id) ?? []);
  const there = spots.flatMap(({ id }) => worn[id] ?? []);
  const set = (change: Partial<Piercing> | null) => onChange({ ...recipe, piercings: withPiercing(worn, picked, change) });

  /** Changes what is worn in the places picked, piercing none that is not yet. */
  const adjust = (change: Partial<Piercing>) => onChange({ ...recipe, piercings: withPiercing(worn, spots.filter(({ id }) => worn[id]).map(({ id }) => id), change) });

  const jewel = spots.length ? shared(spots.map(({ id }) => worn[id]?.jewel ?? null)) : undefined;
  const jewels = JEWELS.filter(({ id }) => spots.every(({ site }) => site.jewels.includes(id)));
  const like = there[0] ?? (spots[0] && usualPiercing(spots[0].site));
  const adorned = there.filter((piercing) => piercing.jewel !== 'empty');
  const stones = there.filter((piercing) => hasStone(piercing.jewel));
  const middle = (key: PiercingAmount, of: readonly Piercing[]) => of.reduce((sum, piercing) => sum + piercing[key], 0) / Math.max(1, of.length);
  const usual = usualPiercing(PIERCING_AREAS[0].spots[0].site);

  const named = over ?? (picked.size === 1 ? [...picked][0] : null);
  const only = named ? spotOf(named) : null;
  const pair = !over && picked.size === 2 && spots.length === 2 && spots[0].site === spots[1].site ? spots[0].site : null;
  const title = only?.label ?? (pair ? `${pair.label}, both sides` : picked.size ? `${picked.size} places picked` : 'Pick a place');
  const about = only ? wornWords(worn[only.id]) : picked.size ? (jewel === null ? 'Not pierced' : there.length === spots.length && jewel ? wornWords(shared(there.map(wornWords)) ? there[0] : { ...there[0] }) : 'Different in each') : 'here or on the character';
  // Of the places picked, or of all on this part of the body.
  const covers = [...new Set((spots.length ? spots : PIERCING_AREAS.find(({ id }) => id === area)!.spots).flatMap(({ id }) => clothesOver(kit, recipe, id) ?? []))];

  return (
    <>
      <Section title="Piercings" actions={Object.keys(worn).length > 0 && <IconButton label="Take out every piercing" onClick={() => onChange({ ...recipe, piercings: NO_PIERCINGS })}><ResetIcon size={12} /></IconButton>}>
        <Segmented
          label="Part of the body"
          value={area}
          onChange={(next) => onLook(PIERCING_AREAS.find(({ id }) => id === next)!.spots[0].id)}
          options={PIERCING_AREAS.map(({ id, label, hint, spots: all }) => {
            const count = all.filter((spot) => worn[spot.id]).length;
            return { value: id, label: count ? `${label} (${count})` : label, hint };
          })}
          className="mb-2 !flex [&>button]:flex-1"
        />
        <PiercingChart area={area} worn={worn} tone={recipe.skinTone} picked={picked} onPick={onPick} over={over} onOver={onOver} />
        <div className="mt-2 flex h-8 items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs text-ink">{title}</p>
            <p className="truncate text-2xs text-ink-3">{about}</p>
          </div>
          <label className="flex shrink-0 items-center gap-1.5 text-2xs text-ink-2" title="Picking a place picks the same one on the other side too">
            <input type="checkbox" checked={both} onChange={(event) => onBoth(event.target.checked)} />
            Both sides
          </label>
        </div>
        {covers.length > 0 && <p className="mt-1 text-2xs leading-4 text-ink-3">{spots.length ? 'Hidden' : 'Places here are hidden'} under the {covers.map((label) => label[0].toLowerCase() + label.slice(1)).join(' and the ')}. Other clothes, on the Clothes page, may show {spots.length === 1 ? 'it' : 'them'}.</p>}
      </Section>

      {spots.length > 0 && like && (
        <>
          <Section title="Jewellery">
            <ItemPicker
              label="Jewellery"
              columns={4}
              captions
              choices={[{ id: null, label: 'Not pierced' }, ...jewels].map(({ id, label }) => ({ id, label, picture: null, drawing: id && <JewelPicture piercing={{ ...like, jewel: id }} /> }))}
              value={jewel === undefined ? '' : jewel}
              onChange={(id) => set(id ? { jewel: id as JewelId } : null)}
            />
          </Section>
          {adorned.length > 0 && (
            <Section title="Metal">
              <Swatches label="Metal" colours={METALS} value={METALS[FINISHES.findIndex(({ id }) => id === shared(adorned.map(({ finish }) => finish)))]?.hex ?? null} onChange={(hex) => adjust({ finish: FINISHES.find((finish) => finish.hex === hex)!.id })} fixed />
            </Section>
          )}
          {stones.length > 0 && (
            <Section title="Stone">
              <ItemPicker
                label="Cut"
                columns={4}
                captions
                choices={STONE_CUTS.map(({ id, label }) => ({ id, label, picture: null, drawing: <JewelPicture piercing={{ ...stones[0], jewel: 'gem', cut: id }} /> }))}
                value={shared(stones.map(({ cut }) => cut)) ?? ''}
                onChange={(id) => adjust({ cut: id as StoneCut })}
              />
              <div className="mt-2"><Swatches label="Stone colour" colours={GEM_COLOURS} value={shared(stones.map(({ stone }) => stone)) ?? null} onChange={(stone) => adjust({ stone })} /></div>
            </Section>
          )}
          {there.length > 0 && (
            <Section title="Size and healing">
              <div className="space-y-2">
                {adorned.length > 0 && (
                  <SettingRow label="Size" hint="Smaller or larger jewellery" value={middle('size', adorned)} min={0} max={1} shown={percent(middle('size', adorned))} changed={adorned.some(({ size }) => size !== usual.size)} onChange={(size) => adjust({ size })} onReset={() => adjust({ size: usual.size })} />
                )}
                <SettingRow label={adorned.length ? 'Thickness' : 'Hole'} hint="How thick the wire or post is, and so how wide the hole" value={middle('thick', there)} min={0} max={1} shown={percent(middle('thick', there))} changed={there.some(({ thick }) => thick !== usual.thick)} onChange={(thick) => adjust({ thick })} onReset={() => adjust({ thick: usual.thick })} />
                <SettingRow label="Healing" hint="From healed long ago to just pierced: red, swollen and crusted" value={middle('fresh', there)} min={0} max={1} shown={healed(middle('fresh', there))} changed={there.some(({ fresh }) => fresh > 0)} onChange={(fresh) => adjust({ fresh })} onReset={() => adjust({ fresh: 0 })} />
              </div>
            </Section>
          )}
        </>
      )}

      <Section title="Ready-made">
        <div role="group" aria-label="Ready-made piercings" className="flex flex-wrap gap-1">
          {PIERCING_SETS.map(({ id, label, hint, worn: all }) => {
            const chosen = changedPiercings(all, worn).length === 0;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={chosen}
                title={hint}
                onClick={() => onChange({ ...recipe, piercings: all })}
                className={`h-6 rounded px-2 text-2xs transition-colors duration-75 ${chosen ? 'bg-accent/20 text-accent' : 'bg-well text-ink-2 hover:bg-white/5 hover:text-ink'}`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </Section>
    </>
  );
};
