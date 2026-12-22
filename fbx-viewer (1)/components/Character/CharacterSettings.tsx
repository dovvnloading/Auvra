import React, { useEffect, useState } from 'react';
import { SearchIcon } from '../UI/Icons';
import { ColourField } from '../UI/ColourPicker';
import { Section, TextInput } from '../UI/kit';
import { DEFAULT_MACROS, ageInYears, ageSetting, isOneWay, type BodyMacros } from '../../utils/character/body';
import { FACE_MOVEMENTS, FACE_PARTS } from '../../utils/character/faceMovements';
import type { CharacterKit, KitItemKind, KitItemSlot, KitSlider } from '../../utils/character/kit';
import { hairPicture } from '../../utils/character/loadKit';
import { NATURAL_SWAY, wearing, type CharacterRecipe, type RecipeItemKey } from '../../utils/character/recipe';
import { EYE_COLOURS, irisColours } from '../../utils/character/skin';
import { swingingHair } from '../../utils/character/softParts';
import { ItemPicker, SettingGroup, SettingRow, type PickerChoice } from './controls';
import { ClothColours } from './ClothSettings';
import { FacialHair, FollowingColour, MakeupGroup } from './LookSettings';
import { DETAIL_GROUPS, SLIDER_ORDER, SLIDER_WORDS, type DetailPage } from './sliderWords';

export type SettingsPage = 'people' | 'body' | 'face' | 'skin' | 'teeth' | 'piercings' | 'hair' | 'clothes';

/** Words for a setting by where it stands: the ends, the middle, and between. */
type FiveWords = readonly [string, string, string, string, string];
const band = (value: number, words: FiveWords): string => words[value < 0.15 ? 0 : value < 0.4 ? 1 : value <= 0.6 ? 2 : value <= 0.85 ? 3 : 4];

const WEIGHT_WORDS: FiveWords = ['Very thin', 'Thin', 'Average', 'Heavy', 'Very heavy'];
const MUSCLE_WORDS: FiveWords = ['Very soft', 'Soft', 'Average', 'Toned', 'Very muscular'];
const PROPORTION_WORDS: FiveWords = ['Far from ideal', 'Less ideal', 'Average', 'More ideal', 'Ideal'];
const CUP_WORDS: FiveWords = ['Very small', 'Small', 'Average', 'Large', 'Very large'];
const SWING_WORDS: FiveWords = ['Stiff', 'Firm', 'Natural', 'Loose', 'Very loose'];
const FIRMNESS_WORDS: FiveWords = ['Very soft', 'Soft', 'Average', 'Firm', 'Very firm'];

const ANCESTRIES = [
  { key: 'african', label: 'African' },
  { key: 'asian', label: 'Asian' },
  { key: 'caucasian', label: 'European' },
] as const;
type Ancestry = typeof ANCESTRIES[number]['key'];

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

/** A detail's value as shown: how far it has moved, out of a hundred. */
const signed = (value: number): string => {
  const whole = Math.round(value * 100);
  return whole > 0 ? `+${whole}` : whole < 0 ? `−${-whole}` : '0';
};

const sliderLabel = (slider: KitSlider): string => SLIDER_WORDS[slider.id] ?? slider.id;

/** Groups the panel folds open, kept while the tab is closed. */
const openGroups = new Set<string>();

export interface CharacterSettingsProps {
  kit: CharacterKit;
  recipe: CharacterRecipe;
  onChange: (recipe: CharacterRecipe) => void;
  page: Exclude<SettingsPage, 'people' | 'skin' | 'teeth' | 'piercings'>;
  /** A group of shape settings to open and bring into view. */
  reveal: { group: string } | null;
  /** The body's height as made, in centimetres, once known. */
  heightCm: number | null;
  /** The face movement being shown, by kit expression id, and how far. */
  movement: string | null;
  onMovement: (id: string | null) => void;
  movementAmount: number;
  onMovementAmount: (amount: number) => void;
}

/** The settings of the character being made, a page at a time. */
export const CharacterSettings: React.FC<CharacterSettingsProps> = ({ kit, recipe, onChange, page, reveal, heightCm, movement, onMovement, movementAmount, onMovementAmount }) => {
  const [search, setSearch] = useState('');
  const [, setOpenCount] = useState(openGroups.size);
  const { macros, details } = recipe;

  useEffect(() => {
    if (!reveal) return;
    openGroups.add(reveal.group);
    setSearch('');
    setOpenCount(openGroups.size);
    // Once it is open: its settings come into view under its name.
    requestAnimationFrame(() => document.getElementById(`shape-${reveal.group}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, [reveal]);

  const setMacros = (changes: Partial<BodyMacros>) => onChange({ ...recipe, macros: { ...macros, ...changes } });
  const setDetail = (id: string, value: number) => {
    const next = { ...details };
    if (value) next[id] = value;
    else delete next[id];
    onChange({ ...recipe, details: next });
  };
  const resetDetails = (ids: readonly string[]) => {
    const next = { ...details };
    for (const id of ids) delete next[id];
    onChange({ ...recipe, details: next });
  };
  const setItem = (key: RecipeItemKey, id: string | null) => onChange(wearing(recipe, key, id));

  // Ancestry shares are kept summing to a whole: moving one shares what is left among the others as they were.
  const ancestryTotal = ANCESTRIES.reduce((sum, { key }) => sum + macros[key], 0) || 1;
  const shareOf = (key: Ancestry) => macros[key] / ancestryTotal;
  const setShare = (key: Ancestry, share: number) => {
    const others = ANCESTRIES.filter((entry) => entry.key !== key);
    const othersTotal = others.reduce((sum, entry) => sum + shareOf(entry.key), 0);
    const changes: Partial<BodyMacros> = { [key]: share };
    for (const other of others) changes[other.key] = othersTotal > 1e-6 ? shareOf(other.key) / othersTotal * (1 - share) : (1 - share) / others.length;
    setMacros(changes);
  };
  const ancestryChanged = ANCESTRIES.some(({ key }) => Math.abs(shareOf(key) - 1 / 3) > 0.005);

  const choices = (kind: KitItemKind, slot?: KitItemSlot, none = 'None'): PickerChoice[] => [
    { id: null, label: none, picture: null },
    ...kit.items.filter((item) => item.kind === kind && item.slot === slot).map((item) => ({ id: item.id, label: item.label, picture: item.thumbUrl })),
  ];

  const hairStyles = (coily: boolean): PickerChoice[] => kit.items
    .filter((item) => item.kind === 'hair' && Boolean(item.material.coils) === coily)
    .map(({ id, label, thumbUrl }) => ({ id, label, picture: hairPicture(id) ?? thumbUrl }));

  const toggleGroup = (id: string) => {
    if (openGroups.has(id)) openGroups.delete(id);
    else openGroups.add(id);
    setOpenCount(openGroups.size);
  };

  const groupsOf = (detailPage: DetailPage) => {
    const wanted = search.trim().toLowerCase();
    return DETAIL_GROUPS.filter((group) => group.page === detailPage).map((group) => {
      const all = kit.sliders
        .filter((slider) => group.kitGroups.includes(slider.group))
        .sort((a, b) => (SLIDER_ORDER.get(a.id) ?? 1e6) - (SLIDER_ORDER.get(b.id) ?? 1e6));
      const shown = wanted && !group.label.toLowerCase().includes(wanted) ? all.filter((slider) => sliderLabel(slider).toLowerCase().includes(wanted)) : all;
      return { group, all, shown };
    }).filter(({ shown }) => shown.length > 0);
  };

  const shapeGroups = (detailPage: DetailPage) => {
    const groups = groupsOf(detailPage);
    return (
      <>
        <div className="border-b border-line p-2">
          <div className="relative">
            <SearchIcon size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ink-3" />
            <TextInput value={search} onChange={(event) => setSearch(event.target.value)} placeholder={detailPage === 'face' ? 'Find a face shape' : 'Find a body shape'} aria-label="Find a shape" className="pl-6" />
          </div>
        </div>
        {groups.length === 0 && <p className="border-b border-line px-3 py-4 text-center text-2xs text-ink-3">No shape matches.</p>}
        {groups.map(({ group, all, shown }) => {
          const changed = all.filter((slider) => details[slider.id]);
          return (
            <SettingGroup
              key={group.id}
              id={`shape-${group.id}`}
              label={group.label}
              open={Boolean(search.trim()) || openGroups.has(group.id)}
              onToggle={() => toggleGroup(group.id)}
              changed={changed.length}
              onReset={() => resetDetails(changed.map((slider) => slider.id))}
            >
              {shown.map((slider) => {
                const value = details[slider.id] ?? 0;
                const label = sliderLabel(slider);
                return (
                  <SettingRow
                    key={slider.id}
                    label={label}
                    value={value}
                    min={isOneWay(slider) ? 0 : -1}
                    max={1}
                    shown={signed(value)}
                    changed={value !== 0}
                    onChange={(next) => setDetail(slider.id, next)}
                    onReset={() => setDetail(slider.id, 0)}
                    hint={slider.left ? `${label}: both sides alike` : undefined}
                  />
                );
              })}
            </SettingGroup>
          );
        })}
      </>
    );
  };

  if (page === 'body') {
    const male = macros.gender >= 0.995;
    return (
      <>
        <Section title="Body">
          <div className="space-y-2">
            <SettingRow
              label="Gender"
              value={macros.gender}
              min={0}
              max={1}
              shown={macros.gender <= 0.005 ? 'Female' : male ? 'Male' : `${Math.round(macros.gender * 100)}% male`}
              changed={false}
              onChange={(gender) => setMacros({ gender })}
              onReset={() => undefined}
            />
            <SettingRow
              label="Age"
              value={Math.round(ageInYears(macros.age))}
              min={1}
              max={90}
              step={1}
              shown={`${Math.round(ageInYears(macros.age))} years`}
              changed={macros.age !== DEFAULT_MACROS.age}
              onChange={(years) => setMacros({ age: ageSetting(years) })}
              onReset={() => setMacros({ age: DEFAULT_MACROS.age })}
            />
            <SettingRow
              label="Height"
              value={macros.height}
              min={0}
              max={1}
              shown={heightCm === null ? '' : `${heightCm} cm`}
              changed={macros.height !== DEFAULT_MACROS.height}
              onChange={(height) => setMacros({ height })}
              onReset={() => setMacros({ height: DEFAULT_MACROS.height })}
            />
            <SettingRow label="Weight" value={macros.weight} min={0} max={1} shown={band(macros.weight, WEIGHT_WORDS)} changed={macros.weight !== DEFAULT_MACROS.weight} onChange={(weight) => setMacros({ weight })} onReset={() => setMacros({ weight: DEFAULT_MACROS.weight })} />
            <SettingRow label="Muscle" value={macros.muscle} min={0} max={1} shown={band(macros.muscle, MUSCLE_WORDS)} changed={macros.muscle !== DEFAULT_MACROS.muscle} onChange={(muscle) => setMacros({ muscle })} onReset={() => setMacros({ muscle: DEFAULT_MACROS.muscle })} />
            <SettingRow label="Proportions" value={macros.proportions} min={0} max={1} shown={band(macros.proportions, PROPORTION_WORDS)} changed={macros.proportions !== DEFAULT_MACROS.proportions} onChange={(proportions) => setMacros({ proportions })} onReset={() => setMacros({ proportions: DEFAULT_MACROS.proportions })} />
            <SettingRow
              label="Breast size"
              value={macros.cupSize}
              min={0}
              max={1}
              shown={band(macros.cupSize, CUP_WORDS)}
              changed={macros.cupSize !== DEFAULT_MACROS.cupSize}
              disabled={male}
              hint={male ? 'For a body with some female share: move Gender toward female' : undefined}
              onChange={(cupSize) => setMacros({ cupSize })}
              onReset={() => setMacros({ cupSize: DEFAULT_MACROS.cupSize })}
            />
            <SettingRow
              label="Breast firmness"
              value={macros.firmness}
              min={0}
              max={1}
              shown={band(macros.firmness, FIRMNESS_WORDS)}
              changed={macros.firmness !== DEFAULT_MACROS.firmness}
              disabled={male}
              hint={male ? 'For a body with some female share: move Gender toward female' : undefined}
              onChange={(firmness) => setMacros({ firmness })}
              onReset={() => setMacros({ firmness: DEFAULT_MACROS.firmness })}
            />
          </div>
        </Section>
        <Section title="Ancestry">
          <div className="space-y-2">
            {ANCESTRIES.map(({ key, label }) => (
              <SettingRow
                key={key}
                label={label}
                value={shareOf(key)}
                min={0}
                max={1}
                shown={`${Math.round(shareOf(key) * 100)}%`}
                changed={ancestryChanged}
                onChange={(share) => setShare(key, share)}
                onReset={() => setMacros({ african: 1 / 3, asian: 1 / 3, caucasian: 1 / 3 })}
              />
            ))}
          </div>
          <p className="mt-2 text-2xs leading-4 text-ink-3">Blends the shape of the face and body. Skin tone is on the Skin page.</p>
        </Section>
        <h3 className="px-3 pb-1.5 pt-3 text-2xs font-medium text-ink-3">Shape</h3>
        {shapeGroups('body')}
      </>
    );
  }

  if (page === 'face') {
    return (
      <>
        <Section title="Eye colour">
          <div role="group" aria-label="Eye colour" className="flex flex-wrap gap-1.5">
            {EYE_COLOURS.map((colour) => {
              const chosen = colour.id === recipe.eyeColour;
              return (
                <button
                  key={colour.id}
                  type="button"
                  aria-pressed={chosen}
                  aria-label={colour.label}
                  title={colour.label}
                  onClick={() => onChange({ ...recipe, eyeColour: colour.id })}
                  style={{ background: `radial-gradient(circle, #0b0908 0 24%, ${colour.inner} 30%, ${colour.outer} 60%, #15100d 71%)` }}
                  className={`h-7 w-7 rounded-full transition-shadow duration-75 ${chosen ? 'ring-2 ring-accent ring-offset-1 ring-offset-panel' : 'ring-1 ring-line hover:ring-gray-600'}`}
                />
              );
            })}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <ColourField value={irisColours(recipe.eyeColour)[1]} onChange={(eyeColour) => onChange({ ...recipe, eyeColour: eyeColour.toLowerCase() })} label="Eye colour of your own" showHex />
          </div>
        </Section>
        <Section title="Brows">
          <ItemPicker label="Brows" choices={choices('eyebrows')} value={recipe.brows} onChange={(id) => setItem('brows', id)} columns={4} />
          <div className="mt-2">
            <FollowingColour label="Brow and lash colour" value={recipe.browColour} hair={recipe.hairColour} onChange={(browColour) => onChange({ ...recipe, browColour })} />
          </div>
        </Section>
        <Section title="Lashes">
          <ItemPicker label="Lashes" choices={choices('eyelashes')} value={recipe.lashes} onChange={(id) => setItem('lashes', id)} columns={4} />
        </Section>
        <MakeupGroup recipe={recipe} onChange={onChange} open={openGroups.has('makeup')} onToggle={() => toggleGroup('makeup')} />
        <h3 className="px-3 pb-1.5 pt-3 text-2xs font-medium text-ink-3">Shape</h3>
        {shapeGroups('face')}
        <SettingGroup label="Face movements" open={openGroups.has('movements')} onToggle={() => toggleGroup('movements')} changed={0} onReset={() => undefined}>
          <p className="text-2xs leading-4 text-ink-3">Saved with the character as shapes a game sets by these names. Pick one to see it.</p>
          {FACE_PARTS.map((part) => (
            <div key={part.id}>
              <h4 className="mb-1 text-2xs text-ink-3">{part.label}</h4>
              <div className="flex flex-wrap gap-1">
                {FACE_MOVEMENTS.filter((entry) => entry.part === part.id && kit.expressions.some((expression) => expression.id === entry.id)).map((entry) => {
                  const shown = movement === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      aria-pressed={shown}
                      onClick={() => onMovement(shown ? null : entry.id)}
                      className={`h-6 rounded px-2 text-2xs transition-colors duration-75 ${shown ? 'bg-accent/20 text-accent' : 'bg-well text-ink-2 hover:bg-white/5 hover:text-ink'}`}
                    >
                      {entry.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {movement && (
            <SettingRow label="How far" value={movementAmount} min={0} max={1} shown={`${Math.round(movementAmount * 100)}%`} changed={false} onChange={onMovementAmount} onReset={() => undefined} />
          )}
        </SettingGroup>
      </>
    );
  }

  if (page === 'hair') {
    return (
      <>
        <Section title="Style">
          <h4 className="mb-1 text-2xs text-ink-3">Straight and wavy</h4>
          <ItemPicker label="Straight and wavy hair" choices={[{ id: null, label: 'No hair', picture: null }, ...hairStyles(false)]} value={recipe.hair} onChange={(id) => setItem('hair', id)} captions />
          <h4 className="mb-1 mt-2 text-2xs text-ink-3">Coils, braids and locs</h4>
          <ItemPicker label="Coils, braids and locs" choices={hairStyles(true)} value={recipe.hair} onChange={(id) => setItem('hair', id)} captions />
        </Section>
        {swingingHair(recipe.hair) && (
          <Section title="Movement">
            <SettingRow
              label="Swing"
              hint="How freely it moves as the character does. Have them walk or run to see it"
              value={recipe.sway}
              min={0}
              max={1}
              shown={band(recipe.sway, SWING_WORDS)}
              changed={recipe.sway !== NATURAL_SWAY}
              onChange={(sway) => onChange({ ...recipe, sway })}
              onReset={() => onChange({ ...recipe, sway: NATURAL_SWAY })}
            />
          </Section>
        )}
        <Section title="Colour">
          <div className="flex items-center gap-2">
            <ColourField value={recipe.hairColour} onChange={(hairColour) => onChange({ ...recipe, hairColour: hairColour.toLowerCase() })} label="Hair colour" showHex />
          </div>
          <div role="group" aria-label="Natural hair colours" className="mt-2 flex flex-wrap gap-1.5">
            {HAIR_COLOURS.map((colour) => {
              const chosen = colour.hex === recipe.hairColour;
              return (
                <button
                  key={colour.hex}
                  type="button"
                  aria-pressed={chosen}
                  aria-label={colour.label}
                  title={colour.label}
                  onClick={() => onChange({ ...recipe, hairColour: colour.hex })}
                  style={{ background: colour.hex }}
                  className={`h-6 w-6 rounded-full transition-shadow duration-75 ${chosen ? 'ring-2 ring-accent ring-offset-1 ring-offset-panel' : 'ring-1 ring-line hover:ring-gray-600'}`}
                />
              );
            })}
          </div>
          <p className="mt-2 text-2xs leading-4 text-ink-3">Brows, lashes and facial hair follow it until you give them their own.</p>
        </Section>
        <FacialHair recipe={recipe} onChange={onChange} />
      </>
    );
  }

  const outfits = choices('clothes', 'outfit');
  const cutFor = (fits: 'female' | 'male') => outfits.filter((choice) => choice.id && kit.item(choice.id)?.fits === fits);
  return (
    <>
      <Section title="Colours">
        <ClothColours recipe={recipe} onChange={onChange} />
      </Section>
      <Section title="Outfit">
        <ItemPicker label="Outfit" choices={outfits.slice(0, 1)} value={recipe.outfit} onChange={(id) => setItem('outfit', id)} captions />
        <h4 className="mb-1 mt-2 text-2xs text-ink-3">Women&rsquo;s cut</h4>
        <ItemPicker label="Women’s cut outfits" choices={cutFor('female')} value={recipe.outfit} onChange={(id) => setItem('outfit', id)} captions />
        <h4 className="mb-1 mt-2 text-2xs text-ink-3">Men&rsquo;s cut</h4>
        <ItemPicker label="Men’s cut outfits" choices={cutFor('male')} value={recipe.outfit} onChange={(id) => setItem('outfit', id)} captions />
        <p className="mt-2 text-2xs leading-4 text-ink-3">Any outfit fits any body.</p>
      </Section>
      <Section title="Shoes">
        <ItemPicker label="Shoes" choices={choices('clothes', 'shoes')} value={recipe.shoes} onChange={(id) => setItem('shoes', id)} captions />
      </Section>
      <Section title="Hat">
        <ItemPicker label="Hat" choices={choices('clothes', 'hat')} value={recipe.hat} onChange={(id) => setItem('hat', id)} captions />
      </Section>
    </>
  );
};
