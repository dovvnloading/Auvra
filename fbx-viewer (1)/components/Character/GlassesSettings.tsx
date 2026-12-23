import React from 'react';
import { ColourField } from '../UI/ColourPicker';
import { ResetIcon } from '../UI/Icons';
import { IconButton, Section } from '../UI/kit';
import { FRAMES, FRAME_MADE, frameNamed, freshGlasses, isColoured, sameGlasses, type FrameId, type Glasses } from '../../utils/character/glasses';
import { clothesPicture } from '../../utils/character/loadKit';
import type { CharacterRecipe } from '../../utils/character/recipe';
import { ItemPicker, Labelled, SettingRow, Swatches } from './controls';

/** The glasses a character wears: their frame, what that is made of, how they sit and what their lenses are like. */

const darkness = (dark: number): string => (dark < 0.02 ? 'Clear' : dark < 0.35 ? 'Light tint' : dark < 0.65 ? 'Tinted' : dark < 0.9 ? 'Sunglasses' : 'Black');
const sizeWords = (size: number): string => ['Small', 'Fitted', 'As it comes', 'Large', 'Oversized'][Math.min(4, Math.round(size * 5))];
const downWords = (down: number): string => (down < 0.1 ? 'Up at the bridge' : down < 0.4 ? 'A little' : down < 0.75 ? 'Halfway' : 'At the tip');

/** Colours lenses are often tinted in. */
const LENS_COLOURS = [
  { hex: '#1b1d1c', label: 'Grey' }, { hex: '#3a2414', label: 'Brown' }, { hex: '#1f3324', label: 'Green' },
  { hex: '#1c2f57', label: 'Blue' }, { hex: '#b9791f', label: 'Amber' }, { hex: '#a83a55', label: 'Rose' },
];
const MADE_SWATCHES = FRAME_MADE.map(({ hex, label }) => ({ hex, label }));

const Check: React.FC<{ label: string; hint: string; checked: boolean; onChange: (checked: boolean) => void }> = ({ label, hint, checked, onChange }) => (
  <label className="flex h-6 items-center gap-1.5 text-2xs text-ink-2" title={hint}>
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    {label}
  </label>
);

export const FramePicker: React.FC<{ recipe: CharacterRecipe; onChange: (recipe: CharacterRecipe) => void }> = ({ recipe, onChange }) => (
  <ItemPicker
    label="Glasses"
    choices={[{ id: null, label: 'None', picture: null }, ...FRAMES.map((frame) => ({ id: frame.id, label: frame.label, picture: clothesPicture(`glasses-${frame.id}`) }))]}
    value={recipe.glasses?.frame ?? null}
    onChange={(id) => id !== (recipe.glasses?.frame ?? null) && onChange({ ...recipe, glasses: id ? freshGlasses(id as FrameId, recipe.glasses) : null })}
    captions
  />
);

export const GlassesSettings: React.FC<{ glasses: Glasses; onChange: (glasses: Glasses) => void }> = ({ glasses, onChange }) => {
  const { label } = frameNamed(glasses.frame)!;
  const fresh = freshGlasses(glasses.frame);
  const set = (change: Partial<Glasses>) => onChange({ ...glasses, ...change });
  return (
    <>
      <Section title={`${label} glasses`} actions={!sameGlasses(glasses, fresh) && <IconButton label="The glasses as they came" onClick={() => onChange(fresh)}><ResetIcon size={12} /></IconButton>}>
        <div className="space-y-2">
          <Labelled label="Made of">
            <Swatches fixed label="What the frame is made of" colours={MADE_SWATCHES} value={FRAME_MADE.find(({ id }) => id === glasses.made)!.hex} onChange={(hex) => set({ made: FRAME_MADE.find((made) => made.hex === hex)!.id })} />
          </Labelled>
          {isColoured(glasses.made) && (
            <Labelled label="Colour"><ColourField value={glasses.colour} onChange={(colour) => set({ colour: colour.toLowerCase() })} label="Colour of the frame" /></Labelled>
          )}
          <SettingRow label="Size" hint="How large the frame is for the face" value={glasses.size} min={0} max={1} shown={sizeWords(glasses.size)} changed={glasses.size !== fresh.size} onChange={(size) => set({ size })} onReset={() => set({ size: fresh.size })} />
          <SettingRow label="Down the nose" hint="How far down the nose they sit" value={glasses.down} min={0} max={1} shown={downWords(glasses.down)} changed={glasses.down !== fresh.down} onChange={(down) => set({ down })} onReset={() => set({ down: fresh.down })} />
        </div>
      </Section>
      <Section title="Lenses">
        <div className="space-y-2">
          <SettingRow label="Darkness" hint="From clear glass to sunglasses" value={glasses.dark} min={0} max={1} shown={darkness(glasses.dark)} changed={glasses.dark !== fresh.dark} onChange={(dark) => set({ dark })} onReset={() => set({ dark: fresh.dark })} />
          {glasses.dark > 0 && (
            <>
              <Labelled label="Tint"><Swatches label="Colour of the lenses" colours={LENS_COLOURS} value={glasses.lens} onChange={(lens) => set({ lens })} /></Labelled>
              <Check label="Clearer lower down" hint="Dark above and lighter towards the cheek" checked={glasses.fade} onChange={(fade) => set({ fade })} />
            </>
          )}
          <Check label="Mirrored" hint="The lenses mirror what is before them" checked={glasses.mirror} onChange={(mirror) => set({ mirror })} />
        </div>
      </Section>
    </>
  );
};
