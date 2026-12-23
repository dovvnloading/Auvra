import React from 'react';
import { FANTASY_SKINS, NO_FANTASY, PUPILS, SKIN_PATTERNS, changedFantasy, type Fantasy, type FantasyEyes, type Pupil, type SkinPattern } from '../../utils/character/fantasy';
import { FOLK, asFolk, folkOf } from '../../utils/character/folk';
import { stagePicture } from '../../utils/character/loadKit';
import type { CharacterRecipe } from '../../utils/character/recipe';
import { EYE_COLOURS, irisColours } from '../../utils/character/skin';
import { ResetIcon } from '../UI/Icons';
import { IconButton, Section } from '../UI/kit';
import { ItemPicker, Labelled, SettingRow, Swatches } from './controls';

/** What a character has that no person has: skin of any colour with patterns and scales, eyes, ears and teeth of another kind. */

const percent = (value: number): string => (value ? `${Math.round(value * 100)}%` : 'None');
const chip = (chosen: boolean): string => `h-6 rounded px-2 text-2xs transition-colors duration-75 ${chosen ? 'bg-accent/20 text-accent' : 'bg-well text-ink-2 hover:bg-white/5 hover:text-ink'}`;

const PATTERN_COLOURS = [
  { hex: '#1a1210', label: 'Black' }, { hex: '#2a1c14', label: 'Dark brown' }, { hex: '#3f4a2c', label: 'Dark green' }, { hex: '#1f3a5f', label: 'Dark blue' },
  { hex: '#7a1f1a', label: 'Dark red' }, { hex: '#e9e2d4', label: 'Cream' }, { hex: '#e0a21a', label: 'Yellow' },
];
const SCALE_COLOURS = [
  { hex: '#2f5a2c', label: 'Green' }, { hex: '#1f5f8a', label: 'Blue' }, { hex: '#7a1f1a', label: 'Red' }, { hex: '#b98a2e', label: 'Gold' },
  { hex: '#8f98a0', label: 'Silver' }, { hex: '#1c1a20', label: 'Black' },
];
const IRISES = [
  { hex: '#e8c21c', label: 'Yellow' }, { hex: '#e0761a', label: 'Orange' }, { hex: '#c01818', label: 'Red' }, { hex: '#d3a5ff', label: 'Violet' },
  { hex: '#25d6c2', label: 'Turquoise' }, { hex: '#5fd0ff', label: 'Ice blue' }, { hex: '#7bd03a', label: 'Bright green' }, { hex: '#eef0f0', label: 'White' },
];
const WHITES = [
  { hex: '#0d0b0c', label: 'Black' }, { hex: '#7a1414', label: 'Red' }, { hex: '#c9a84a', label: 'Yellow' }, { hex: '#1f3a5f', label: 'Blue' }, { hex: '#6b4a8a', label: 'Violet' },
];

const PUPIL_PATHS: Partial<Record<Pupil, string>> = {
  slit: 'M12 3.5C15 8.5 15 15.5 12 20.5 9 15.5 9 8.5 12 3.5Z', bar: 'M6 9.5h12v5H6z', cross: 'M10.3 5h3.4v5.3H19v3.4h-5.3V19h-3.4v-5.3H5v-3.4h5.3z',
  star: 'M12 5l1.7 4.8 5 .1-4 3 1.5 4.9-4.2-2.9-4.2 2.9 1.5-4.9-4-3 5-.1z', heart: 'M12 18.5C6.5 14.5 5.5 12 5.5 10a3.3 3.3 0 0 1 6.5-1 3.3 3.3 0 0 1 6.5 1c0 2-1 4.5-6.5 8.5z',
};
/** An iris with a pupil of a kind, as a small drawing. */
const PupilDrawing: React.FC<{ pupil: Pupil; colour: string }> = ({ pupil, colour }) => {
  const [inner, outer] = irisColours(colour);
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="h-4/5 w-4/5">
      <circle cx="12" cy="12" r="11" fill={outer} stroke="#15100d" strokeWidth="1.2" />
      <circle cx="12" cy="12" r="7" fill={inner} />
      {pupil === 'round' ? <circle cx="12" cy="12" r="4.4" fill="#0b0908" /> : PUPIL_PATHS[pupil] && <path d={PUPIL_PATHS[pupil]} fill="#0b0908" />}
    </svg>
  );
};

/** The colour a pattern starts in. */
const usualColour = (kind: SkinPattern | null): string | undefined => SKIN_PATTERNS.find(({ id }) => id === kind)?.colour;

/** A colour that may be left as the character's own. */
const OwnOr: React.FC<{ label: string; own: string; colours: readonly { hex: string; label: string }[]; value: string | null; onChange: (hex: string | null) => void }> = ({ label, own, colours, value, onChange }) => (
  <div className="flex items-start gap-1.5">
    <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} className={`${chip(value === null)} shrink-0`}>{own}</button>
    <Swatches label={label} colours={colours} value={value} onChange={onChange} />
  </div>
);

export const FantasySettings: React.FC<{ recipe: CharacterRecipe; onChange: (recipe: CharacterRecipe) => void }> = ({ recipe, onChange }) => {
  const { fantasy, teeth } = recipe;
  const { skin, pattern, scales, eyes, ears } = fantasy;
  const set = <Part extends keyof Fantasy>(part: Part, change: Partial<Fantasy[Part]>) => onChange({ ...recipe, fantasy: { ...fantasy, [part]: { ...fantasy[part], ...change } } });
  const plain = (part: keyof Fantasy) => onChange({ ...recipe, fantasy: { ...fantasy, [part]: NO_FANTASY[part] } });
  const changed = new Set(changedFantasy(fantasy, NO_FANTASY));
  const reset = (part: keyof Fantasy, label: string) => changed.has(`fantasy ${part}`) && <IconButton label={label} onClick={() => plain(part)}><ResetIcon size={12} /></IconButton>;
  /** A slider for one amount of a part. */
  const row = <Part extends keyof Fantasy>(part: Part, key: keyof Fantasy[Part] & string, label: string, hint: string, shown: (value: number) => string = percent, least = 0) => {
    const [value, usual] = [fantasy[part][key] as number, NO_FANTASY[part][key] as number];
    return <SettingRow label={label} hint={hint} value={value} min={least} max={1} shown={shown(value)} changed={value !== usual} onChange={(next) => set(part, { [key]: next } as Partial<Fantasy[Part]>)} onReset={() => set(part, { [key]: usual } as Partial<Fantasy[Part]>)} />;
  };
  const sizeWords = (value: number): string => ['Tiny', 'Small', 'Medium', 'Large', 'Huge'][Math.min(4, Math.floor(value * 5))];
  const eyeColour = eyes.colour ?? recipe.eyeColour;
  const setEyes = (change: Partial<FantasyEyes>) => set('eyes', change);
  const named = (value: string) => (value.startsWith('#') ? value : irisColours(value)[1]);
  const irises = [...IRISES, ...EYE_COLOURS.filter(({ id }) => ['brown', 'green', 'blue'].includes(id)).map(({ outer, label }) => ({ hex: outer, label }))];

  return (
    <>
      <Section title="Folk">
        <ItemPicker
          label="Folk"
          columns={4}
          captions
          choices={FOLK.map(({ id, label }) => ({ id, label, picture: stagePicture('folk', id) }))}
          value={folkOf(recipe)?.id ?? ''}
          onChange={(id) => onChange(asFolk(recipe, FOLK.find((folk) => folk.id === id)!))}
        />
        <p className="mt-2 text-2xs leading-4 text-ink-3">Sets everything on this page. The face, build, hair and clothes stay.</p>
      </Section>

      <Section title="Skin" actions={reset('skin', 'Skin of its own colour')}>
        <div className="space-y-2">
          <OwnOr label="Skin colour" own="Its own" colours={FANTASY_SKINS} value={skin.colour} onChange={(colour) => set('skin', { colour })} />
          {skin.colour && row('skin', 'amount', 'Strength', 'With less of the colour, more of the skin under it comes through')}
          {row('skin', 'under', 'Paler below', 'How much paler the throat, belly, palms and the insides of arms and legs are')}
        </div>
      </Section>

      <Section title="Pattern" actions={reset('pattern', 'No pattern')}>
        <ItemPicker
          label="Pattern"
          columns={4}
          captions
          choices={[{ id: null, label: 'None', picture: null }, ...SKIN_PATTERNS.map(({ id, label }) => ({ id, label, picture: stagePicture('folk', `pattern-${id}`) }))]}
          value={pattern.kind}
          onChange={(id) => {
            const kind = id as SkinPattern | null;
            // A colour that was chosen stays with the next pattern.
            set('pattern', { kind, colour: pattern.kind && pattern.colour !== usualColour(pattern.kind) ? pattern.colour : usualColour(kind) ?? pattern.colour });
          }}
        />
        {pattern.kind && (
          <div className="mt-2 space-y-2">
            <Labelled label="Colour"><Swatches label="Colour of the pattern" colours={PATTERN_COLOURS} value={pattern.colour} onChange={(colour) => set('pattern', { colour })} /></Labelled>
            {row('pattern', 'amount', 'Strength', 'How strongly the pattern shows')}
            {row('pattern', 'size', 'Size', 'How large the pattern is', sizeWords)}
          </div>
        )}
      </Section>

      <Section title="Scales" actions={reset('scales', 'No scales')}>
        <div className="space-y-2">
          {row('scales', 'amount', 'How much they cover', 'From a few on the back and shoulders to all of the body')}
          {scales.amount > 0 && (
            <>
              {row('scales', 'size', 'Size', 'How large each scale is; those of the face and hands are smaller', sizeWords)}
              {row('scales', 'shine', 'Shine', 'From dry to wet')}
              <OwnOr label="Scale colour" own="As the skin" colours={SCALE_COLOURS} value={scales.colour} onChange={(colour) => set('scales', { colour })} />
            </>
          )}
        </div>
      </Section>

      <Section title="Eyes" actions={reset('eyes', 'Eyes as people have them')}>
        <div className="space-y-2">
          <ItemPicker
            label="Pupils"
            columns={7}
            choices={PUPILS.map(({ id, label }) => ({ id, label: `${label} pupils`, picture: null, drawing: <PupilDrawing pupil={id} colour={eyeColour} /> }))}
            value={eyes.pupil}
            onChange={(id) => setEyes({ pupil: id as Pupil })}
          />
          {eyes.pupil !== 'none' && row('eyes', 'wide', 'Pupil size', 'How wide they are open')}
          {row('eyes', 'iris', 'Iris size', 'From a person\'s to filling the eye', (value) => (value ? percent(value) : 'As people'))}
          {row('eyes', 'glow', 'Glow', 'Light that comes from the irises themselves')}
          <div>
            <h4 className="mb-1 text-2xs text-ink-3">Colour</h4>
            <OwnOr label="Eye colour" own="Its own" colours={irises} value={eyes.colour && named(eyes.colour)} onChange={(colour) => setEyes({ colour })} />
          </div>
          <div>
            <h4 className="mb-1 text-2xs text-ink-3">Right eye</h4>
            <OwnOr label="Colour of the right eye" own="As the left" colours={irises} value={eyes.other && named(eyes.other)} onChange={(other) => setEyes({ other })} />
          </div>
          <div>
            <h4 className="mb-1 text-2xs text-ink-3">Whites</h4>
            <OwnOr label="Colour of the whites" own="White" colours={WHITES} value={eyes.whites} onChange={(whites) => setEyes({ whites })} />
          </div>
        </div>
      </Section>

      <Section title="Ears" actions={reset('ears', 'Ears as people have them')}>
        <div className="space-y-2">
          {row('ears', 'long', 'Pointed', 'How far the tips are drawn out')}
          {ears.long > 0 && (
            <>
              {row('ears', 'lift', 'Raised', 'Hanging, back or straight up', (value) => (Math.abs(value) < 0.05 ? 'Up and back' : value < 0 ? `${Math.round(-value * 100)}% hanging` : `${Math.round(value * 100)}% upright`), -1)}
              {row('ears', 'out', 'Spread', 'How far they stand off the head')}
            </>
          )}
        </div>
      </Section>

      <Section title="Teeth" actions={(teeth.fangs > 0 || teeth.sharp > 0) && <IconButton label="Teeth as people have them" onClick={() => onChange({ ...recipe, teeth: { ...teeth, fangs: 0, sharp: 0 } })}><ResetIcon size={12} /></IconButton>}>
        <div className="space-y-2">
          <SettingRow label="Fangs" hint="Upper canines drawn out to long points" value={teeth.fangs} min={0} max={1} shown={percent(teeth.fangs)} changed={teeth.fangs > 0} onChange={(fangs) => onChange({ ...recipe, teeth: { ...teeth, fangs } })} onReset={() => onChange({ ...recipe, teeth: { ...teeth, fangs: 0 } })} />
          <SettingRow label="All pointed" hint="Every tooth filed to a point, as a shark has them" value={teeth.sharp} min={0} max={1} shown={percent(teeth.sharp)} changed={teeth.sharp > 0} onChange={(sharp) => onChange({ ...recipe, teeth: { ...teeth, sharp } })} onReset={() => onChange({ ...recipe, teeth: { ...teeth, sharp: 0 } })} />
          <p className="text-2xs leading-4 text-ink-3">Colour, shape and work on single teeth are on the Dentistry page.</p>
        </div>
      </Section>
    </>
  );
};
