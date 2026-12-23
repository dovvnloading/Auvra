import React, { useEffect, useState } from 'react';
import { SearchIcon } from '../UI/Icons';
import { ColourField } from '../UI/ColourPicker';
import { Section, Segmented, TextInput } from '../UI/kit';
import { DEFAULT_MACROS, ageInYears, ageSetting, canDiffer, isOneWay, sidesOf, type BodyMacros } from '../../utils/character/body';
import type { CharacterKit, KitItemKind, KitSlider } from '../../utils/character/kit';
import { naturalHair } from '../../utils/character/hairDye';
import { takesBeads } from '../../utils/character/hairBeads';
import { hairLengths } from '../../utils/character/hairLength';
import { hairPicture } from '../../utils/character/loadKit';
import { NATURAL_SWAY, wearing, withShape, type CharacterRecipe, type RecipeItemKey } from '../../utils/character/recipe';
import { EYE_COLOURS, irisColours } from '../../utils/character/skin';
import { swingingHair } from '../../utils/character/softParts';
import { ItemPicker, SettingGroup, SettingRow, type PickerChoice } from './controls';
import { ClothesSettings } from './ClothesSettings';
import { BeadSettings } from './BeadSettings';
import { FaceShapePicker, TakeSettings } from './FaceSettings';
import { HairColour, HairLength } from './HairSettings';
import { FacialHair, FollowingColour, MakeupGroup } from './LookSettings';
import { DETAIL_GROUPS, SLIDER_ORDER, SLIDER_WORDS, type DetailPage } from './sliderWords';
import type { TakeWork } from './useTakes';

export type SettingsPage = 'people' | 'body' | 'face' | 'sculpt' | 'skin' | 'teeth' | 'piercings' | 'hair' | 'clothes' | 'fantasy';

/** Words for a setting by where it stands: the ends, the middle, and between. */
type FiveWords = readonly [string, string, string, string, string];
const band = (value: number, words: FiveWords): string => words[value < 0.15 ? 0 : value < 0.4 ? 1 : value <= 0.6 ? 2 : value <= 0.85 ? 3 : 4];

const WEIGHT_WORDS: FiveWords = ['Very thin', 'Thin', 'Average', 'Heavy', 'Very heavy'];
const MUSCLE_WORDS: FiveWords = ['Very soft', 'Soft', 'Average', 'Toned', 'Very muscular'];
const PROPORTION_WORDS: FiveWords = ['Far from ideal', 'Less ideal', 'Average', 'More ideal', 'Ideal'];
const CUP_WORDS: FiveWords = ['Very small', 'Small', 'Average', 'Large', 'Very large'];
const SWING_WORDS: FiveWords = ['Stiff', 'Firm', 'Natural', 'Loose', 'Very loose'];
const FIRMNESS_WORDS: FiveWords = ['Very soft', 'Soft', 'Average', 'Firm', 'Very firm'];

/** Whether shapes are set on both sides of the body alike, or on one. */
export type ShapeSide = 'both' | 'left' | 'right';
const SIDES: readonly { value: ShapeSide; label: string; hint: string }[] = [
  { value: 'both', label: 'Both sides', hint: 'Shapes the left and the right alike' },
  { value: 'left', label: 'Left', hint: "Shapes the character's own left side alone" },
  { value: 'right', label: 'Right', hint: "Shapes the character's own right side alone" },
];

const ANCESTRIES = [
  { key: 'african', label: 'African' },
  { key: 'asian', label: 'Asian' },
  { key: 'caucasian', label: 'European' },
] as const;
type Ancestry = typeof ANCESTRIES[number]['key'];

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
  page: Exclude<SettingsPage, 'people' | 'sculpt' | 'skin' | 'teeth' | 'piercings' | 'fantasy'>;
  /** Which side of the body the shape settings are for: the character's own left and right. */
  side: ShapeSide;
  onSide: (side: ShapeSide) => void;
  /** A group of shape settings to open and bring into view. */
  reveal: { group: string } | null;
  /** The body's height as made, in centimetres, once known. */
  heightCm: number | null;
  /** Performances of the face, on the stage. */
  takes: TakeWork;
  /** The shapes of the face being shown, by their names, and how far. */
  movement: readonly string[];
  onMovement: (names: readonly string[]) => void;
  movementAmount: number;
  onMovementAmount: (amount: number) => void;
  /** Asks for the whole body or the face to be in view. */
  onLookAt: (view: 'body' | 'face') => void;
}

/** The settings of the character being made, a page at a time. */
export const CharacterSettings: React.FC<CharacterSettingsProps> = ({ kit, recipe, onChange, page, side, onSide, reveal, heightCm, takes, movement, onMovement, movementAmount, onMovementAmount, onLookAt }) => {
  const [search, setSearch] = useState('');
  const [, setOpenCount] = useState(openGroups.size);
  const { macros, details, uneven } = recipe;

  useEffect(() => {
    if (!reveal) return;
    openGroups.add(reveal.group);
    setSearch('');
    setOpenCount(openGroups.size);
    // Once it is open: its settings come into view under its name.
    requestAnimationFrame(() => document.getElementById(`shape-${reveal.group}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, [reveal]);

  const setMacros = (changes: Partial<BodyMacros>) => onChange({ ...recipe, macros: { ...macros, ...changes } });
  const resetDetails = (ids: readonly string[]) => {
    const next = { ...recipe, details: { ...details }, uneven: { ...uneven } };
    for (const id of ids) {
      delete next.details[id];
      delete next.uneven[id];
    }
    onChange(next);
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

  const choices = (kind: KitItemKind): PickerChoice[] => [
    { id: null, label: 'None', picture: null },
    ...kit.items.filter((item) => item.kind === kind).map((item) => ({ id: item.id, label: item.label, picture: item.thumbUrl })),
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
        .filter((slider) => group.kitGroups.includes(slider.group) && (side === 'both' || canDiffer(kit, slider)))
        .sort((a, b) => (SLIDER_ORDER.get(a.id) ?? 1e6) - (SLIDER_ORDER.get(b.id) ?? 1e6));
      const shown = wanted && !group.label.toLowerCase().includes(wanted) ? all.filter((slider) => sliderLabel(slider).toLowerCase().includes(wanted)) : all;
      return { group, all, shown };
    }).filter(({ shown }) => shown.length > 0);
  };

  const shapeGroups = (detailPage: DetailPage) => {
    const groups = groupsOf(detailPage);
    return (
      <>
        <div className="flex items-center gap-2 border-b border-line p-2">
          <Segmented label="Side" value={side} onChange={onSide} options={SIDES} className="shrink-0" />
          <div className="relative min-w-0 flex-1">
            <SearchIcon size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ink-3" />
            <TextInput value={search} onChange={(event) => setSearch(event.target.value)} placeholder={detailPage === 'face' ? 'Find a face shape' : 'Find a body shape'} aria-label="Find a shape" className="pl-6" />
          </div>
        </div>
        {groups.length === 0 && <p className="border-b border-line px-3 py-4 text-center text-2xs text-ink-3">{side === 'both' ? 'No shape matches.' : 'No shape with a side of its own matches.'}</p>}
        {groups.map(({ group, all, shown }) => {
          const changed = all.filter((slider) => details[slider.id] || uneven[slider.id]);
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
                const sides = sidesOf(slider, details, uneven);
                const differs = sides[0] !== sides[1];
                const value = side === 'both' ? details[slider.id] ?? 0 : sides[side === 'left' ? 0 : 1];
                const label = sliderLabel(slider);
                const set = (next: number) => onChange(withShape(kit, recipe, slider, next, side));
                return (
                  <SettingRow
                    key={slider.id}
                    label={label}
                    value={value}
                    min={isOneWay(slider) ? 0 : -1}
                    max={1}
                    shown={side === 'both' && differs ? `Left ${signed(sides[0])}, right ${signed(sides[1])}` : signed(value)}
                    changed={value !== 0 || differs}
                    onChange={set}
                    onReset={() => (side === 'both' ? resetDetails([slider.id]) : set(0))}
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
    // Folk of fantasy may have eyes of a colour of their own; one chosen here takes its place.
    const { eyes } = recipe.fantasy;
    const eyeColour = eyes.colour ?? recipe.eyeColour;
    const setEyeColour = (colour: string) => onChange({ ...recipe, eyeColour: colour, fantasy: eyes.colour ? { ...recipe.fantasy, eyes: { ...eyes, colour: null } } : recipe.fantasy });
    return (
      <>
        <Section title="Eye colour">
          <div role="group" aria-label="Eye colour" className="flex flex-wrap gap-1.5">
            {EYE_COLOURS.map((colour) => {
              const chosen = colour.id === eyeColour;
              return (
                <button
                  key={colour.id}
                  type="button"
                  aria-pressed={chosen}
                  aria-label={colour.label}
                  title={colour.label}
                  onClick={() => setEyeColour(colour.id)}
                  style={{ background: `radial-gradient(circle, #0b0908 0 24%, ${colour.inner} 30%, ${colour.outer} 60%, #15100d 71%)` }}
                  className={`h-7 w-7 rounded-full transition-shadow duration-75 ${chosen ? 'ring-2 ring-accent ring-offset-1 ring-offset-panel' : 'ring-1 ring-line hover:ring-gray-600'}`}
                />
              );
            })}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <ColourField value={irisColours(eyeColour)[1]} onChange={(colour) => setEyeColour(colour.toLowerCase())} label="Eye colour of your own" showHex />
          </div>
        </Section>
        <Section title="Brows">
          <ItemPicker label="Brows" choices={choices('eyebrows')} value={recipe.brows} onChange={(id) => setItem('brows', id)} columns={4} />
          <div className="mt-2">
            <FollowingColour label="Brow and lash colour" value={recipe.browColour} hair={naturalHair(recipe)} onChange={(browColour) => onChange({ ...recipe, browColour })} />
          </div>
        </Section>
        <Section title="Lashes">
          <ItemPicker label="Lashes" choices={choices('eyelashes')} value={recipe.lashes} onChange={(id) => setItem('lashes', id)} columns={4} />
        </Section>
        <MakeupGroup recipe={recipe} onChange={onChange} open={openGroups.has('makeup')} onToggle={() => toggleGroup('makeup')} />
        <h3 className="px-3 pb-1.5 pt-3 text-2xs font-medium text-ink-3">Shape</h3>
        {shapeGroups('face')}
        <SettingGroup label="Speech and recordings" open={openGroups.has('takes')} onToggle={() => toggleGroup('takes')} changed={0} onReset={() => undefined}>
          <TakeSettings recipe={recipe} onChange={onChange} work={takes} />
        </SettingGroup>
        <SettingGroup label="Movements of the face" open={openGroups.has('movements')} onToggle={() => toggleGroup('movements')} changed={0} onReset={() => undefined}>
          <FaceShapePicker shown={movement} onShow={onMovement} amount={movementAmount} onAmount={onMovementAmount} />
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
        {(swingingHair(recipe.hair) || hairLengths(recipe.hair)) && (
          <Section title="Length and movement">
            <div className="space-y-2">
              <HairLength recipe={recipe} onChange={onChange} />
              {swingingHair(recipe.hair) && (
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
              )}
            </div>
          </Section>
        )}
        <HairColour recipe={recipe} onChange={onChange} />
        {takesBeads(recipe.hair) && <BeadSettings recipe={recipe} onChange={onChange} />}
        <FacialHair recipe={recipe} onChange={onChange} />
      </>
    );
  }

  return <ClothesSettings kit={kit} recipe={recipe} onChange={onChange} onLookAt={onLookAt} />;
};
