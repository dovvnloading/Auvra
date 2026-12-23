import React, { useEffect } from 'react';
import { EAR_CHOICES } from '../../utils/character/beastEars';
import { FANTASY_SKINS, NO_FANTASY, PUPILS, SKIN_PATTERNS, changedFantasy, isFurred, type Fantasy, type FantasyEyes, type Pupil, type SkinPattern } from '../../utils/character/fantasy';
import { FOLK, asFolk, folkOf } from '../../utils/character/folk';
import type { GrownSetting } from '../../utils/character/grownParts';
import { HORN_CHOICES } from '../../utils/character/horns';
import { stagePicture } from '../../utils/character/loadKit';
import type { CharacterRecipe } from '../../utils/character/recipe';
import { EYE_COLOURS, irisColours } from '../../utils/character/skin';
import { TAIL_CHOICES } from '../../utils/character/tails';
import { ResetIcon } from '../UI/Icons';
import { IconButton, Section } from '../UI/kit';
import { ItemPicker, Labelled, SettingRow, Swatches } from './controls';

/** What a character has that no person has: skin of any colour with patterns and scales, eyes, ears and teeth of another kind, horns, claws, and an animal's ears and tail. */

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

const HORN_COLOURS = [
  { hex: '#1c1716', label: 'Black' }, { hex: '#4a3a2e', label: 'Dark brown' }, { hex: '#8a6b48', label: 'Brown' }, { hex: '#cdbb98', label: 'Bone' },
  { hex: '#efe8da', label: 'Ivory' }, { hex: '#7a1f1a', label: 'Red' }, { hex: '#b98a2e', label: 'Gold' },
];
const FUR_COLOURS = [
  { hex: '#1b1817', label: 'Black' }, { hex: '#4a2e20', label: 'Dark brown' }, { hex: '#8a5c38', label: 'Brown' }, { hex: '#b5602a', label: 'Russet' },
  { hex: '#c79a5c', label: 'Golden' }, { hex: '#7d7a78', label: 'Grey' }, { hex: '#efe6d8', label: 'White' },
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

/** What was last gone to because it was clicked. */
let revealed: { of: GrownSetting } | null = null;

export const FantasySettings: React.FC<{
  recipe: CharacterRecipe;
  onChange: (recipe: CharacterRecipe) => void;
  /** What was clicked on the character, to be shown. */
  reveal: { of: GrownSetting } | null;
}> = ({ recipe, onChange, reveal }) => {
  useEffect(() => {
    // Not again as the page is come back to.
    if (!reveal || reveal === revealed) return;
    revealed = reveal;
    requestAnimationFrame(() => document.getElementById(`fantasy-${reveal.of}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, [reveal]);
  const { fantasy, teeth } = recipe;
  const { skin, pattern, scales, eyes, ears, horns, tusks, claws, beastEars, tail, fur } = fantasy;
  const set = <Part extends keyof Fantasy>(part: Part, change: Partial<Fantasy[Part]>) => onChange({ ...recipe, fantasy: { ...fantasy, [part]: { ...fantasy[part], ...change } } });
  const plain = (part: keyof Fantasy) => onChange({ ...recipe, fantasy: { ...fantasy, [part]: NO_FANTASY[part] } });
  const furryTail = isFurred({ beastEars: NO_FANTASY.beastEars, tail });
  const changed = new Set(changedFantasy(fantasy, NO_FANTASY));
  const reset = (part: keyof Fantasy, label: string) => changed.has(`fantasy ${part === 'beastEars' ? 'animal ears' : part}`) && <IconButton label={label} onClick={() => plain(part)}><ResetIcon size={12} /></IconButton>;
  /** A slider for one amount of a part. */
  const row = <Part extends keyof Fantasy>(part: Part, key: keyof Fantasy[Part] & string, label: string, hint: string, shown: (value: number) => string = percent, least = 0) => {
    const [value, usual] = [fantasy[part][key] as number, NO_FANTASY[part][key] as number];
    return <SettingRow label={label} hint={hint} value={value} min={least} max={1} shown={shown(value)} changed={value !== usual} onChange={(next) => set(part, { [key]: next } as Partial<Fantasy[Part]>)} onReset={() => set(part, { [key]: usual } as Partial<Fantasy[Part]>)} />;
  };
  /** The kinds a part comes in, by their pictures. */
  const kinds = (label: string, choices: readonly { id: string; label: string }[], part: 'horns' | 'beastEars' | 'tail', pictures: string) => (
    <ItemPicker
      label={label}
      columns={5}
      captions
      choices={[{ id: null, label: 'None', picture: null }, ...choices.map((choice) => ({ ...choice, picture: stagePicture('folk', `${pictures}-${choice.id}`) }))]}
      value={fantasy[part].kind}
      onChange={(kind) => onChange({ ...recipe, fantasy: { ...fantasy, [part]: { ...fantasy[part], kind } } as Fantasy })}
    />
  );
  /** Words for a slider from one end to the other with its usual place in the middle. */
  const between = (less: string, usual: string, more: string) => (value: number): string => (Math.abs(value) < 0.05 ? usual : `${Math.round(Math.abs(value) * 100)}% ${value < 0 ? less : more}`);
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
          columns={5}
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

      <Section id="fantasy-beastEars" title="Animal ears" actions={reset('beastEars', 'No animal ears')}>
        {kinds('Animal ears', EAR_CHOICES, 'beastEars', 'ears')}
        {beastEars.kind && (
          <div className="mt-2 space-y-2">
            {row('beastEars', 'size', 'Size', 'How large they are', sizeWords)}
            {row('beastEars', 'lift', 'Raised', 'Laid back or pricked up', between('back', 'Upright', 'forward'), -1)}
            {row('beastEars', 'spread', 'Spread', 'How far apart they sit')}
          </div>
        )}
      </Section>

      <Section id="fantasy-horns" title="Horns" actions={reset('horns', 'No horns')}>
        {kinds('Horns', HORN_CHOICES, 'horns', 'horns')}
        {horns.kind && (
          <div className="mt-2 space-y-2">
            {row('horns', 'size', 'Size', 'How long they are', sizeWords)}
            {row('horns', 'thick', 'Thickness', 'From slender to heavy')}
            {row('horns', 'curl', 'Curl', 'How far they bend')}
            {horns.kind !== 'unicorn' && row('horns', 'spread', 'Spread', 'How far they lean apart', between('closer', 'As usual', 'wider'), -1)}
            {row('horns', 'lean', 'Lean', 'How far they lean forward or back', between('back', 'As usual', 'forward'), -1)}
            <div>
              <h4 className="mb-1 text-2xs text-ink-3">Colour</h4>
              <OwnOr label="Colour of the horns" own="As usual" colours={HORN_COLOURS} value={horns.colour} onChange={(colour) => set('horns', { colour })} />
            </div>
            <div>
              <h4 className="mb-1 text-2xs text-ink-3">Tips</h4>
              <OwnOr label="Colour of the tips" own="As usual" colours={HORN_COLOURS} value={horns.tip} onChange={(tip) => set('horns', { tip })} />
            </div>
          </div>
        )}
      </Section>

      <Section id="fantasy-tail" title="Tail" actions={reset('tail', 'No tail')}>
        {kinds('Tail', TAIL_CHOICES, 'tail', 'tail')}
        {tail.kind && (
          <div className="mt-2 space-y-2">
            {row('tail', 'size', 'Length', 'How long it is', sizeWords)}
            {row('tail', 'thick', 'Thickness', 'From slender to full')}
            {row('tail', 'lift', 'Raised', 'Hanging or held high', between('lower', 'As usual', 'higher'), -1)}
            {row('tail', 'curl', 'Curl', 'How far its end turns up')}
          </div>
        )}
      </Section>

      {isFurred(fantasy) && (
        <Section title="Fur" actions={reset('fur', 'Fur like the hair')}>
          <div className="space-y-2">
            <OwnOr label="Colour of the fur" own="As the hair" colours={FUR_COLOURS} value={fur.colour} onChange={(colour) => set('fur', { colour })} />
            {beastEars.kind && (
              <div>
                <h4 className="mb-1 text-2xs text-ink-3">Tips of the ears</h4>
                <OwnOr label="Colour of the ears' tips" own="As the rest" colours={FUR_COLOURS} value={fur.earTips} onChange={(earTips) => set('fur', { earTips })} />
              </div>
            )}
            {furryTail && (
              <div>
                <h4 className="mb-1 text-2xs text-ink-3">End of the tail</h4>
                <OwnOr label="Colour of the tail's end" own="As the rest" colours={FUR_COLOURS} value={fur.tailTip} onChange={(tailTip) => set('fur', { tailTip })} />
              </div>
            )}
            {furryTail && !pattern.kind && <p className="text-2xs leading-4 text-ink-3">With stripes, spots or rosettes as the pattern, the tail is ringed.</p>}
          </div>
        </Section>
      )}

      <Section id="fantasy-claws" title="Claws" actions={reset('claws', 'Nails as people have them')}>
        <div className="space-y-2">
          {row('claws', 'long', 'Length', 'Claws in place of the nails of hands and bare feet')}
          {claws.long > 0 && <Labelled label="Colour"><Swatches label="Colour of the claws" colours={HORN_COLOURS} value={claws.colour} onChange={(colour) => set('claws', { colour })} /></Labelled>}
        </div>
      </Section>

      <Section id="fantasy-tusks" title="Teeth" actions={(teeth.fangs > 0 || teeth.sharp > 0 || tusks.long > 0) && <IconButton label="Teeth as people have them" onClick={() => onChange({ ...recipe, fantasy: { ...fantasy, tusks: NO_FANTASY.tusks }, teeth: { ...teeth, fangs: 0, sharp: 0 } })}><ResetIcon size={12} /></IconButton>}>
        <div className="space-y-2">
          <SettingRow label="Fangs" hint="Upper canines drawn out to long points" value={teeth.fangs} min={0} max={1} shown={percent(teeth.fangs)} changed={teeth.fangs > 0} onChange={(fangs) => onChange({ ...recipe, teeth: { ...teeth, fangs } })} onReset={() => onChange({ ...recipe, teeth: { ...teeth, fangs: 0 } })} />
          <SettingRow label="All pointed" hint="Every tooth filed to a point, as a shark has them" value={teeth.sharp} min={0} max={1} shown={percent(teeth.sharp)} changed={teeth.sharp > 0} onChange={(sharp) => onChange({ ...recipe, teeth: { ...teeth, sharp } })} onReset={() => onChange({ ...recipe, teeth: { ...teeth, sharp: 0 } })} />
          {row('tusks', 'long', 'Tusks', 'Lower canines that stand up out of the mouth')}
          {tusks.long > 0 && row('tusks', 'spread', 'Spread of the tusks', 'How far apart their ends are')}
          <p className="text-2xs leading-4 text-ink-3">Colour, shape and work on single teeth are on the Dentistry page.</p>
        </div>
      </Section>
    </>
  );
};
