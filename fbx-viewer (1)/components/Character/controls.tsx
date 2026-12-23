import React from 'react';
import { ChevronDownIcon, ChevronRightIcon, CrossIcon, ResetIcon } from '../UI/Icons';
import { ColourField } from '../UI/ColourPicker';
import { IconButton } from '../UI/kit';

/**
 * The character creator's controls: a setting with a slider, a group of them that folds away, and
 * a picker of add-ons by their pictures.
 */

/** A setting with a slider: its name and what its value means above, the slider below. */
export const SettingRow: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** The value in words or units. */
  shown: string;
  /** Whether it has moved from where it starts: shows the value brighter and offers a way back. */
  changed: boolean;
  onChange: (value: number) => void;
  onReset: () => void;
  disabled?: boolean;
  /** Why it is off, or what it does. */
  hint?: string;
}> = ({ label, value, min, max, step = 0.01, shown, changed, onChange, onReset, disabled = false, hint }) => (
  <div className={disabled ? 'opacity-40' : undefined} title={hint}>
    <div className="flex h-5 items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-2xs text-ink-2" title={label}>{label}</span>
      <span className={`shrink-0 text-2xs tabular-nums ${changed ? 'text-ink' : 'text-ink-3'}`}>{shown}</span>
      {changed && !disabled
        ? <IconButton label={`Reset ${label.toLowerCase()}`} onClick={onReset} className="-mr-1 !h-5 !w-5"><ResetIcon size={11} /></IconButton>
        : <span aria-hidden className="-mr-1 w-5 shrink-0" />}
    </div>
    <input
      type="range"
      aria-label={label}
      aria-valuetext={shown}
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(Number(event.target.value))}
      className="block h-4 w-full"
    />
  </div>
);

/** A named stretch of settings that folds away, with how many of them have moved. */
export const SettingGroup: React.FC<{
  id?: string;
  label: string;
  open: boolean;
  onToggle: () => void;
  changed: number;
  onReset: () => void;
  children: React.ReactNode;
}> = ({ id, label, open, onToggle, changed, onReset, children }) => (
  <div id={id} className="border-b border-line">
    <div className="flex h-8 items-center gap-1 pl-2 pr-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex h-full min-w-0 flex-1 items-center gap-1.5 text-left text-xs text-ink-2 transition-colors duration-75 hover:text-ink"
      >
        {open ? <ChevronDownIcon size={12} className="shrink-0 text-ink-3" /> : <ChevronRightIcon size={12} className="shrink-0 text-ink-3" />}
        <span className="truncate">{label}</span>
        {changed > 0 && <span className="shrink-0 text-2xs text-ink-3">{changed} changed</span>}
      </button>
      {changed > 0 && <IconButton label={`Reset all of ${label.toLowerCase()}`} onClick={onReset}><ResetIcon size={12} /></IconButton>}
    </div>
    {open && <div className="space-y-2 px-3 pb-3">{children}</div>}
  </div>
);

/** A choice with its name before it. */
export const Labelled: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex min-h-7 items-center gap-2">
    <span className="w-14 shrink-0 text-xs text-ink-2">{label}</span>
    {children}
  </div>
);

export interface PickerChoice {
  /** Null for wearing none. */
  id: string | null;
  label: string;
  picture: string | null;
  /** Drawn in place of a picture. */
  drawing?: React.ReactNode;
}

/** Add-ons to choose one of, by their pictures. */
export const ItemPicker: React.FC<{
  label: string;
  choices: readonly PickerChoice[];
  value: string | null;
  onChange: (id: string | null) => void;
  /** Names under the pictures, for add-ons whose names say what they are. */
  captions?: boolean;
  columns?: 3 | 4 | 5 | 6 | 7;
  disabled?: boolean;
}> = ({ label, choices, value, onChange, captions = false, columns = 3, disabled = false }) => (
  <div role="group" aria-label={label} className={`grid gap-1 ${{ 3: 'grid-cols-3', 4: 'grid-cols-4', 5: 'grid-cols-5', 6: 'grid-cols-6', 7: 'grid-cols-7' }[columns]}`}>
    {choices.map((choice) => {
      const chosen = choice.id === value;
      return (
        <button
          key={choice.id ?? 'none'}
          type="button"
          aria-pressed={chosen}
          aria-label={choice.label}
          title={choice.label}
          disabled={disabled}
          onClick={() => onChange(choice.id)}
          className={`flex min-w-0 flex-col gap-1 rounded p-1 text-left transition-colors duration-75 disabled:pointer-events-none ${chosen ? 'bg-accent/15 text-ink' : 'text-ink-2 hover:bg-white/5 hover:text-ink'}`}
        >
          <span className={`flex aspect-square w-full items-center justify-center overflow-hidden rounded-sm bg-well ${chosen ? 'ring-1 ring-accent' : ''}`}>
            {choice.picture
              ? <img src={choice.picture} alt="" draggable={false} className="h-full w-full object-cover" />
              : choice.drawing ?? <CrossIcon size={16} className="text-ink-3" />}
          </span>
          {captions && <span className="line-clamp-2 break-words text-2xs leading-4">{choice.label}</span>}
        </button>
      );
    })}
  </div>
);

/** Colours to choose one of, with a box at the end for any other unless they are fixed. */
export const Swatches: React.FC<{
  label: string;
  colours: readonly { hex: string; label: string }[];
  /** As #rrggbb, or null while none is chosen. */
  value: string | null;
  onChange: (hex: string) => void;
  disabled?: boolean;
  /** Only these: no box for one of your own. */
  fixed?: boolean;
}> = ({ label, colours, value, onChange, disabled = false, fixed = false }) => (
  <div role="group" aria-label={label} className={`flex flex-wrap items-center gap-1.5 ${disabled ? 'opacity-40' : ''}`}>
    {colours.map((colour) => {
      const chosen = colour.hex === value;
      return (
        <button
          key={colour.hex}
          type="button"
          aria-pressed={chosen}
          aria-label={colour.label}
          title={colour.label}
          disabled={disabled}
          onClick={() => onChange(colour.hex)}
          style={{ background: colour.hex }}
          className={`h-6 w-6 rounded-full transition-shadow duration-75 ${chosen ? 'ring-2 ring-accent ring-offset-1 ring-offset-panel' : 'ring-1 ring-line hover:ring-gray-600'}`}
        />
      );
    })}
    {!fixed && (
      <>
        <span aria-hidden className="mx-0.5 h-4 w-px bg-line" />
        <ColourField value={value ?? colours[0].hex} onChange={(hex) => onChange(hex.toLowerCase())} label={`${label} of your own`} disabled={disabled} />
      </>
    )}
  </div>
);
