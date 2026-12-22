import React, { useRef, useState } from 'react';
import { ColourField } from '../UI/ColourPicker';
import { ChevronDownIcon, ResetIcon } from '../UI/Icons';
import { IconButton, Popover } from '../UI/kit';
import { CLOTH_PATTERNS, GARMENTS, PATTERN_SIZES, PLAIN_CLOTH, isUndyed, type ClothLook, type ClothPattern, type GarmentPart } from '../../utils/character/clothLook';
import type { CharacterRecipe } from '../../utils/character/recipe';
import { SettingRow } from './controls';

/** The colours and patterns of what a character wears, a row for each part of it. */

/** A small sample of a pattern in its two colours. */
const sampleOf = (pattern: ClothPattern, ground: string, second: string): React.CSSProperties => {
  const half = `${second}80`;
  const dark = 'rgba(0, 0, 0, 0.55)';
  const samples: Record<ClothPattern, string> = {
    plain: ground,
    stripes: `repeating-linear-gradient(0deg, ${second} 0 4px, ${ground} 4px 8px)`,
    pinstripes: `repeating-linear-gradient(90deg, ${second} 0 1px, ${ground} 1px 5px)`,
    checks: `linear-gradient(90deg, ${half} 50%, transparent 50%) 0 0 / 8px 8px, linear-gradient(${half} 50%, transparent 50%) 0 0 / 8px 8px, ${ground}`,
    tartan: `linear-gradient(90deg, ${half} 6px, transparent 6px 8px, ${dark} 8px 9px, transparent 9px) 1px 0 / 14px 14px, linear-gradient(${half} 6px, transparent 6px 8px, ${dark} 8px 9px, transparent 9px) 0 1px / 14px 14px, ${ground}`,
    dots: `radial-gradient(circle, ${second} 1.6px, transparent 2.1px) 0 0 / 7px 7px, ${ground}`,
    camouflage: `radial-gradient(ellipse at 25% 30%, ${second} 24%, transparent 26%), radial-gradient(ellipse at 80% 75%, ${dark} 20%, transparent 22%), radial-gradient(ellipse at 75% 15%, ${half} 26%, transparent 28%), radial-gradient(ellipse at 15% 90%, ${second} 20%, transparent 22%), ${ground}`,
  };
  return { background: samples[pattern] };
};

const PatternPicker: React.FC<{ label: string; look: ClothLook; ground: string; onChange: (look: ClothLook) => void }> = ({ label, look, ground, onChange }) => {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const chosen = CLOTH_PATTERNS.find(({ id }) => id === look.pattern)!;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-label={`${label} pattern`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${label} pattern: ${chosen.label}`}
        onClick={() => setOpen(!open)}
        className={`flex h-6 w-24 shrink-0 items-center gap-1.5 rounded border bg-well pl-1 pr-1.5 text-2xs text-ink-2 transition-colors duration-75 hover:text-ink ${open ? 'border-accent' : 'border-line hover:border-gray-600'}`}
      >
        {look.pattern !== 'plain' && <span aria-hidden className="h-4 w-4 shrink-0 rounded-sm" style={sampleOf(look.pattern, ground, look.second)} />}
        <span className="min-w-0 flex-1 truncate text-left">{chosen.label}</span>
        <ChevronDownIcon size={10} className="shrink-0 text-ink-3" />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} width={232} label={`${label} pattern`}>
        <div className="p-2">
          <div role="group" aria-label="Patterns" className="grid grid-cols-4 gap-1">
            {CLOTH_PATTERNS.map(({ id, label: name }) => {
              const worn = id === look.pattern;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={worn}
                  aria-label={name}
                  title={name}
                  onClick={() => onChange({ ...look, pattern: id })}
                  className={`rounded p-1 transition-colors duration-75 ${worn ? 'bg-accent/15' : 'hover:bg-white/5'}`}
                >
                  <span className={`block h-9 w-full rounded-sm ${worn ? 'ring-1 ring-accent' : ''}`} style={sampleOf(id, ground, look.second)} />
                </button>
              );
            })}
          </div>
          {look.pattern !== 'plain' && (
            <div className="mt-2 space-y-2 border-t border-line pt-2">
              <div className="flex items-center gap-2">
                <ColourField value={look.second} onChange={(second) => onChange({ ...look, second: second.toLowerCase() })} label={`${label} pattern colour`} />
                <span className="text-2xs text-ink-2">{chosen.label} colour</span>
              </div>
              <SettingRow
                label="Pattern size"
                value={look.size}
                min={PATTERN_SIZES.min}
                max={PATTERN_SIZES.max}
                step={0.05}
                shown={`${Math.round(look.size * 100)}%`}
                changed={look.size !== PLAIN_CLOTH.size}
                onChange={(size) => onChange({ ...look, size })}
                onReset={() => onChange({ ...look, size: PLAIN_CLOTH.size })}
              />
            </div>
          )}
        </div>
      </Popover>
    </>
  );
};

const ClothRow: React.FC<{ of: GarmentPart; look: ClothLook | undefined; onChange: (look: ClothLook | null) => void }> = ({ of: { label, colour, plainOnly }, look = PLAIN_CLOTH, onChange }) => {
  const change = (next: ClothLook) => onChange(isUndyed(next) ? null : next);
  const ground = look.colour ?? colour;
  return (
    <div className="flex h-7 items-center gap-2">
      <ColourField value={ground} onChange={(picked) => change({ ...look, colour: picked.toLowerCase() })} label={`${label} colour`} />
      <span className="min-w-0 flex-1 truncate text-2xs text-ink-2">{label}</span>
      {!isUndyed(look) && <IconButton label={`${label} as it came`} onClick={() => onChange(null)}><ResetIcon size={12} /></IconButton>}
      {!plainOnly && <PatternPicker label={label} look={look} ground={ground} onChange={change} />}
    </div>
  );
};

export const ClothColours: React.FC<{ recipe: CharacterRecipe; onChange: (recipe: CharacterRecipe) => void }> = ({ recipe, onChange }) => {
  const parts = [recipe.outfit, recipe.hat, recipe.shoes].flatMap((id) => (id ? GARMENTS[id]?.parts ?? [] : []));
  if (!parts.length) return <p className="text-2xs leading-4 text-ink-3">Nothing is worn yet: pick something below.</p>;
  return (
    <div className="space-y-1">
      {parts.map((part) => (
        <ClothRow
          key={part.part}
          of={part}
          look={recipe.cloth[part.part]}
          onChange={(look) => {
            const cloth = { ...recipe.cloth };
            if (look) cloth[part.part] = look;
            else delete cloth[part.part];
            onChange({ ...recipe, cloth });
          }}
        />
      ))}
    </div>
  );
};
