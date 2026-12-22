import React from 'react';
import { ChevronDownIcon, ChevronRightIcon, CrossIcon, ResetIcon } from '../UI/Icons';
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

export interface PickerChoice {
  /** Null for wearing none. */
  id: string | null;
  label: string;
  picture: string | null;
}

/** Add-ons to choose one of, by their pictures. */
export const ItemPicker: React.FC<{
  label: string;
  choices: readonly PickerChoice[];
  value: string | null;
  onChange: (id: string | null) => void;
  /** Names under the pictures, for add-ons whose names say what they are. */
  captions?: boolean;
  columns?: 3 | 4;
}> = ({ label, choices, value, onChange, captions = false, columns = 3 }) => (
  <div role="group" aria-label={label} className={`grid gap-1 ${columns === 4 ? 'grid-cols-4' : 'grid-cols-3'}`}>
    {choices.map((choice) => {
      const chosen = choice.id === value;
      return (
        <button
          key={choice.id ?? 'none'}
          type="button"
          aria-pressed={chosen}
          aria-label={choice.label}
          title={choice.label}
          onClick={() => onChange(choice.id)}
          className={`flex min-w-0 flex-col gap-1 rounded p-1 text-left transition-colors duration-75 ${chosen ? 'bg-accent/15 text-ink' : 'text-ink-2 hover:bg-white/5 hover:text-ink'}`}
        >
          <span className={`flex aspect-square w-full items-center justify-center overflow-hidden rounded-sm bg-well ${chosen ? 'ring-1 ring-accent' : ''}`}>
            {choice.picture
              ? <img src={choice.picture} alt="" draggable={false} className="h-full w-full object-cover" />
              : <CrossIcon size={16} className="text-ink-3" />}
          </span>
          {captions && <span className="line-clamp-2 break-words text-2xs leading-4">{choice.label}</span>}
        </button>
      );
    })}
  </div>
);
