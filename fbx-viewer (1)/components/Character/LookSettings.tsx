import React from 'react';
import { ColourField } from '../UI/ColourPicker';
import { IconButton, Section } from '../UI/kit';
import { DiceIcon, ResetIcon } from '../UI/Icons';
import { BEARDS, MAKEUP_COLOURS, PLAIN_SKIN, SCARS, type MakeupColours, type SkinDetails } from '../../utils/character/detail';
import { beardPicture } from '../../utils/character/loadKit';
import type { CharacterRecipe } from '../../utils/character/recipe';
import { ItemPicker, SettingGroup, SettingRow } from './controls';

/** What is painted on a face or grows on it: its skin, scars, make-up and facial hair. */

interface LookProps {
  recipe: CharacterRecipe;
  onChange: (recipe: CharacterRecipe) => void;
}

interface FoldingProps extends LookProps {
  open: boolean;
  onToggle: () => void;
}

const percent = (value: number): string => (value ? `${Math.round(value * 100)}%` : 'None');

/** How much of one thing there is, with its colour beside it if it has one. */
const AmountRow: React.FC<LookProps & { of: keyof SkinDetails; label: string; hint?: string; colour?: keyof MakeupColours }> = ({ recipe, onChange, of, label, hint, colour }) => {
  const value = recipe.skin[of];
  const setValue = (amount: number) => onChange({ ...recipe, skin: { ...recipe.skin, [of]: amount } });
  const row = <SettingRow label={label} value={value} min={0} max={1} shown={percent(value)} changed={value !== PLAIN_SKIN[of]} onChange={setValue} onReset={() => setValue(PLAIN_SKIN[of])} hint={hint} />;
  if (!colour) return row;
  return (
    <div className="flex items-center gap-2">
      <ColourField
        value={recipe.makeup[colour]}
        onChange={(picked) => onChange({ ...recipe, makeup: { ...recipe.makeup, [colour]: picked.toLowerCase() }, skin: { ...recipe.skin, [of]: value || 0.6 } })}
        label={`${label} colour`}
        className="h-7 w-7"
      />
      <div className="min-w-0 flex-1">{row}</div>
    </div>
  );
};

const changedOf = ({ skin }: CharacterRecipe, keys: readonly (keyof SkinDetails)[]) => keys.filter((key) => skin[key] !== PLAIN_SKIN[key]).length;
const plainAgain = (recipe: CharacterRecipe, keys: readonly (keyof SkinDetails)[]): CharacterRecipe => ({
  ...recipe, skin: { ...recipe.skin, ...Object.fromEntries(keys.map((key) => [key, PLAIN_SKIN[key]])) },
});

const SKIN_KEYS = ['freckles', 'moles', 'redness', 'lines'] as const;

export const SkinGroup: React.FC<FoldingProps> = ({ recipe, onChange, open, onToggle }) => (
  <SettingGroup label="Skin" open={open} onToggle={onToggle} changed={changedOf(recipe, SKIN_KEYS)} onReset={() => onChange(plainAgain(recipe, SKIN_KEYS))}>
    <AmountRow recipe={recipe} onChange={onChange} of="freckles" label="Freckles" />
    <AmountRow recipe={recipe} onChange={onChange} of="moles" label="Moles" />
    {(recipe.skin.moles > 0 || recipe.skin.freckles > 0) && (
      <button
        type="button"
        onClick={() => onChange({ ...recipe, skin: { ...recipe.skin, arrangement: Math.round(Math.random() * 1000) / 1000 } })}
        className="flex h-6 items-center gap-1.5 rounded bg-well px-2 text-2xs text-ink-2 transition-colors duration-75 hover:bg-white/5 hover:text-ink"
      >
        <DiceIcon size={12} />Put them in other places
      </button>
    )}
    <AmountRow recipe={recipe} onChange={onChange} of="redness" label="Redness" hint="In the cheeks, nose and ears" />
    <AmountRow recipe={recipe} onChange={onChange} of="lines" label="Lines" hint="On top of those that come with age" />
  </SettingGroup>
);

export const ScarGroup: React.FC<FoldingProps> = ({ recipe, onChange, open, onToggle }) => (
  <SettingGroup label="Scars" open={open} onToggle={onToggle} changed={recipe.scars.length} onReset={() => onChange({ ...recipe, scars: [] })}>
    <div role="group" aria-label="Scars" className="flex flex-wrap gap-1">
      {SCARS.map(({ id, label }) => {
        const worn = recipe.scars.includes(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={worn}
            onClick={() => onChange({ ...recipe, scars: SCARS.map((scar) => scar.id).filter((other) => (other === id ? !worn : recipe.scars.includes(other))) })}
            className={`h-6 rounded px-2 text-2xs transition-colors duration-75 ${worn ? 'bg-accent/20 text-accent' : 'bg-well text-ink-2 hover:bg-white/5 hover:text-ink'}`}
          >
            {label}
          </button>
        );
      })}
    </div>
  </SettingGroup>
);

const MAKEUP_KEYS = ['lipstick', 'gloss', 'blush', 'eyeshadow', 'eyeliner'] as const;

export const MakeupGroup: React.FC<FoldingProps> = ({ recipe, onChange, open, onToggle }) => (
  <SettingGroup label="Make-up" open={open} onToggle={onToggle} changed={changedOf(recipe, MAKEUP_KEYS)} onReset={() => onChange({ ...plainAgain(recipe, MAKEUP_KEYS), makeup: { ...MAKEUP_COLOURS } })}>
    <AmountRow recipe={recipe} onChange={onChange} of="lipstick" label="Lipstick" colour="lipstick" />
    <AmountRow recipe={recipe} onChange={onChange} of="blush" label="Blush" colour="blush" />
    <AmountRow recipe={recipe} onChange={onChange} of="eyeshadow" label="Eyeshadow" colour="eyeshadow" />
    <AmountRow recipe={recipe} onChange={onChange} of="eyeliner" label="Eyeliner" />
    <AmountRow recipe={recipe} onChange={onChange} of="gloss" label="Lip gloss" />
  </SettingGroup>
);

/** A colour that follows the hair's until it is given one of its own. */
export const FollowingColour: React.FC<{ label: string; value: string | null; hair: string; onChange: (value: string | null) => void }> = ({ label, value, hair, onChange }) => (
  <div className="flex h-6 items-center gap-2">
    <ColourField value={value ?? hair} onChange={(colour) => onChange(colour.toLowerCase())} label={label} />
    <span className={`min-w-0 flex-1 truncate text-2xs ${value ? 'font-mono text-ink-3' : 'text-ink-3'}`}>{value ?? 'Same as the hair'}</span>
    {value && <IconButton label={`${label} the same as the hair`} onClick={() => onChange(null)}><ResetIcon size={12} /></IconButton>}
  </div>
);

export const FacialHair: React.FC<LookProps> = ({ recipe, onChange }) => (
  <Section title="Facial hair">
    <ItemPicker
      label="Facial hair"
      choices={[{ id: null, label: 'None', picture: null }, ...BEARDS.map(({ id, label }) => ({ id, label, picture: beardPicture(id) }))]}
      value={recipe.beard}
      onChange={(beard) => onChange({ ...recipe, beard })}
      captions
    />
    <div className="mt-2 space-y-2">
      <AmountRow recipe={recipe} onChange={onChange} of="stubble" label="Stubble" />
      {(recipe.beard || recipe.skin.stubble > 0) && <FollowingColour label="Facial hair colour" value={recipe.beardColour} hair={recipe.hairColour} onChange={(beardColour) => onChange({ ...recipe, beardColour })} />}
    </div>
  </Section>
);
