import React, { useEffect, useId, useState } from 'react';
import { ColourField } from '../UI/ColourPicker';
import { Section } from '../UI/kit';
import { DYE_LOOKS, PLAIN_DYE, STREAK_PLACES, naturalHair, sameDye, suggestedDyes, type HairDye } from '../../utils/character/hairDye';
import { hairLengths } from '../../utils/character/hairLength';
import type { CharacterRecipe } from '../../utils/character/recipe';
import { SettingRow, Swatches } from './controls';

/** How long hair is and what colour: its own, and what is dyed into it or has gone grey. */

interface HairProps {
  recipe: CharacterRecipe;
  onChange: (recipe: CharacterRecipe) => void;
}

/** Natural hair colours to start from; the colour box takes any other. */
const HAIR_COLOURS = [
  { hex: '#0f0d0c', label: 'Black' },
  { hex: '#2e2119', label: 'Dark brown' },
  { hex: '#4a3123', label: 'Brown' },
  { hex: '#6b3a22', label: 'Auburn' },
  { hex: '#9a4a24', label: 'Red' },
  { hex: '#8a6a40', label: 'Dark blonde' },
  { hex: '#c9a66b', label: 'Blonde' },
  { hex: '#8d8a86', label: 'Grey' },
  { hex: '#dcd8d0', label: 'White' },
] as const;

const share = (value: number): string => (value ? `${Math.round(value * 100)}%` : 'None');
const chip = (chosen: boolean): string => `h-6 rounded px-2 text-2xs transition-colors duration-75 ${chosen ? 'bg-accent/20 text-accent' : 'bg-well text-ink-2 hover:bg-white/5 hover:text-ink'}`;

/** Drawn locks: how large, how many strands, and by chance which of them take streaks or grey first and how each lies. */
const [LOCK_WIDE, LOCK_HIGH, STRANDS] = [96, 46, 30];
const chanceOf = (number: number): number => Math.abs(Math.sin(number * 127.1 + 3.7) * 43758.5453) % 1;
const STRAND_PATHS = Array.from({ length: STRANDS }, (_, strand) => {
  const x = (strand + 0.5) * LOCK_WIDE / STRANDS;
  const [lean, wave] = [(chanceOf(strand * 7 + 3) - 0.5) * 2.4, 3.2 + chanceOf(strand * 3 + 1) * 1.4];
  return `M${x.toFixed(1)} -1C${(x + wave).toFixed(1)} 13 ${(x - wave + lean).toFixed(1)} 31 ${(x + lean).toFixed(1)} ${LOCK_HIGH + 1}`;
});

/** A lock of hair in a colour and its dye. */
const LockDrawing: React.FC<{ colour: string; dye: HairDye }> = ({ colour, dye }) => {
  const id = useId();
  const melt = 6 + dye.melt * 34;
  const [rootsTo, tipsFrom] = [100 * (0.12 + 0.6 * dye.rootsReach), 100 * (0.97 - 0.92 * dye.tipsReach)];
  const streaked = (strand: number): boolean => {
    const x = (strand + 0.5) / STRANDS;
    if (dye.streaksWhere === 'front') return Math.min(x, 1 - x) < 0.1 + dye.streaksAmount * 0.4;
    if ((dye.streaksWhere === 'left' && x < 0.5) || (dye.streaksWhere === 'right' && x > 0.5)) return false;
    return chanceOf(strand + 1) < dye.streaksAmount;
  };
  // Along the lock and not each strand's own box, so that they all change colour at one height.
  const down = { gradientUnits: 'userSpaceOnUse', x1: 0, y1: 0, x2: 0, y2: LOCK_HIGH } as const;
  const strands = (width: number, colourOf: (strand: number) => string | null) => STRAND_PATHS.map((path, strand) => {
    const stroke = colourOf(strand);
    return stroke && <path key={strand} d={path} fill="none" stroke={stroke} strokeWidth={width} />;
  });
  return (
    <svg viewBox={`0 0 ${LOCK_WIDE} ${LOCK_HIGH}`} aria-hidden className="block w-full">
      <defs>
        {dye.roots && (
          <linearGradient id={`${id}r`} {...down}>
            <stop offset={`${Math.max(0, rootsTo - melt / 2)}%`} stopColor={dye.roots} />
            <stop offset={`${rootsTo + melt / 2}%`} stopColor={dye.roots} stopOpacity="0" />
          </linearGradient>
        )}
        {dye.tips && (
          <linearGradient id={`${id}t`} {...down}>
            <stop offset={`${Math.max(0, tipsFrom - melt / 2)}%`} stopColor={dye.tips} stopOpacity="0" />
            <stop offset={`${Math.min(100, tipsFrom + melt / 2)}%`} stopColor={dye.tips} />
          </linearGradient>
        )}
        <linearGradient id={`${id}s`} {...down}>
          <stop offset="14%" stopColor="#fff" stopOpacity="0" />
          <stop offset="34%" stopColor="#fff" stopOpacity="0.3" />
          <stop offset="60%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width={LOCK_WIDE} height={LOCK_HIGH} fill={colour} />
      {dye.tips && <rect width={LOCK_WIDE} height={LOCK_HIGH} fill={`url(#${id}t)`} />}
      {dye.streaks && strands(3.7, (strand) => (streaked(strand) ? dye.streaks : null))}
      {dye.roots && <rect width={LOCK_WIDE} height={LOCK_HIGH} fill={`url(#${id}r)`} />}
      {dye.grey > 0 && strands(1.7, (strand) => (chanceOf(strand * 5 + 2) < dye.grey ? '#cbc7c0' : null))}
      {/* Light and shade between the strands, and the shine across them. */}
      <g opacity="0.34">{strands(0.9, () => '#000')}</g>
      {strands(1.1, (strand) => (chanceOf(strand * 11 + 4) < 0.6 ? `url(#${id}s)` : null))}
    </svg>
  );
};

/** A colour with how far it reaches: none of it at 0, and choosing the colour brings it in. */
const DyeRow: React.FC<{
  label: string;
  hint: string;
  colour: string | null;
  /** Its colour until one is chosen. */
  offered: string;
  reach: number;
  /** How far it reaches when only its colour has been chosen. */
  usual: number;
  onChange: (colour: string | null, reach: number) => void;
}> = ({ label, hint, colour, offered, reach, usual, onChange }) => {
  const value = colour ? reach : 0;
  return (
    <div className="flex items-center gap-2">
      <ColourField value={colour ?? offered} onChange={(picked) => onChange(picked.toLowerCase(), value || usual)} label={`${label} colour`} className="h-7 w-7" />
      <div className="min-w-0 flex-1">
        <SettingRow label={label} hint={hint} value={value} min={0} max={1} shown={share(value)} changed={value > 0} onChange={(next) => onChange(next ? colour ?? offered : null, next || usual)} onReset={() => onChange(null, usual)} />
      </div>
    </div>
  );
};

const LENGTHS = ['Shortest', 'Shorter', 'As made', 'Longer', 'Longest'] as const;
/** How long a slider has to rest before hair is grown to it, which takes a moment. */
const RESTS_MS = 140;

/** How long the hair is, for a style that can be longer or shorter than it is made. */
export const HairLength: React.FC<HairProps> = ({ recipe, onChange }) => {
  const [moving, setMoving] = useState<number | null>(null);
  const range = hairLengths(recipe.hair);
  useEffect(() => {
    if (moving === null) return;
    const timer = setTimeout(() => {
      setMoving(null);
      if (moving !== recipe.hairLength) onChange({ ...recipe, hairLength: moving });
    }, RESTS_MS);
    return () => clearTimeout(timer);
  }, [moving, recipe, onChange]);
  if (!range) return null;
  const value = Math.min(range[1], Math.max(range[0], moving ?? recipe.hairLength));
  return (
    <SettingRow
      label="Length"
      hint={range[1] ? undefined : 'This style is made as long as it goes. For longer hair choose another'}
      value={value}
      min={range[0]}
      max={range[1]}
      step={0.1}
      shown={LENGTHS[value <= -0.95 ? 0 : value < -0.05 ? 1 : value <= 0.05 ? 2 : value < 0.95 ? 3 : 4]}
      changed={Math.abs(value) > 0.05}
      onChange={setMoving}
      onReset={() => setMoving(0)}
    />
  );
};

const BLENDS = ['Sharp line', 'Quick', 'Soft', 'Very soft'] as const;

export const HairColour: React.FC<HairProps> = ({ recipe, onChange }) => {
  const { dye, hairColour } = recipe;
  const setDye = (changes: Partial<HairDye>) => onChange({ ...recipe, dye: { ...dye, ...changes } });
  const offered = suggestedDyes(hairColour);
  return (
    <Section title="Colour">
      <div className="flex items-center gap-2">
        <ColourField value={hairColour} onChange={(picked) => onChange({ ...recipe, hairColour: picked.toLowerCase() })} label="Hair colour" showHex />
      </div>
      <div className="mt-2">
        <Swatches fixed label="Natural hair colours" colours={HAIR_COLOURS} value={hairColour} onChange={(picked) => onChange({ ...recipe, hairColour: picked })} />
      </div>
      <h4 className="mb-1 mt-3 text-2xs text-ink-3">Dyed or greying</h4>
      <div role="group" aria-label="Dyed or greying" className="grid grid-cols-3 gap-1.5">
        {DYE_LOOKS.map(({ id, label, of }) => {
          const look = { ...PLAIN_DYE, ...of(hairColour) };
          const chosen = sameDye(look, dye);
          return (
            <button key={id} type="button" aria-pressed={chosen} onClick={() => onChange({ ...recipe, dye: look })} className={`overflow-hidden rounded bg-well text-left transition-shadow duration-75 ${chosen ? 'ring-2 ring-accent' : 'ring-1 ring-line hover:ring-gray-600'}`}>
              <LockDrawing colour={hairColour} dye={look} />
              <span className={`block truncate px-1.5 py-1 text-2xs ${chosen ? 'text-accent' : 'text-ink-2'}`} title={label}>{label}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-3 space-y-2">
        <DyeRow label="Roots" hint="Another colour where it grows from the skin" colour={dye.roots} offered={offered.roots} reach={dye.rootsReach} usual={PLAIN_DYE.rootsReach} onChange={(roots, rootsReach) => setDye({ roots, rootsReach })} />
        <DyeRow label="Ends" hint="Another colour towards its ends" colour={dye.tips} offered={offered.tips} reach={dye.tipsReach} usual={PLAIN_DYE.tipsReach} onChange={(tips, tipsReach) => setDye({ tips, tipsReach })} />
        {(dye.roots || dye.tips) && (
          <SettingRow
            label="Blend"
            hint="How softly those run into the hair’s own colour"
            value={dye.melt}
            min={0}
            max={1}
            shown={BLENDS[dye.melt < 0.15 ? 0 : dye.melt < 0.4 ? 1 : dye.melt < 0.75 ? 2 : 3]}
            changed={dye.melt !== PLAIN_DYE.melt}
            onChange={(melt) => setDye({ melt })}
            onReset={() => setDye({ melt: PLAIN_DYE.melt })}
          />
        )}
        <div>
          <DyeRow
            label="Streaks"
            hint="Strands of another colour among the rest"
            colour={dye.streaks}
            offered={offered.streaks}
            reach={dye.streaksAmount}
            usual={PLAIN_DYE.streaksAmount}
            onChange={(streaks, streaksAmount) => setDye({ streaks, streaksAmount, ...(streaks ? {} : { streaksWhere: PLAIN_DYE.streaksWhere }) })}
          />
          {dye.streaks && (
            <div role="group" aria-label="Where the streaks are" className="mt-1 flex flex-wrap gap-1">
              {STREAK_PLACES.map(({ id, label }) => (
                <button key={id} type="button" aria-pressed={dye.streaksWhere === id} onClick={() => setDye({ streaksWhere: id })} className={chip(dye.streaksWhere === id)}>{label}</button>
              ))}
            </div>
          )}
        </div>
        <SettingRow label="Greying" hint="Grey hairs among the rest, at the temples first" value={dye.grey} min={0} max={1} shown={share(dye.grey)} changed={dye.grey > 0} onChange={(grey) => setDye({ grey })} onReset={() => setDye({ grey: 0 })} />
      </div>
      <p className="mt-2 text-2xs leading-4 text-ink-3">
        {naturalHair(recipe) === hairColour ? 'Brows, lashes and facial hair follow the hair’s colour until you give them their own.' : 'Brows, lashes and facial hair follow the roots until you give them a colour of their own.'}
      </p>
    </Section>
  );
};
