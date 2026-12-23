import React, { useEffect, useRef, useState } from 'react';
import { blendRecipes, type BlendPart } from '../../utils/character/blend';
import type { CharacterKit } from '../../utils/character/kit';
import { loadReadyPeople, type ReadyPerson } from '../../utils/character/loadKit';
import type { RollOptions, RollPart } from '../../utils/character/random';
import { rollRecipe } from '../../utils/character/random';
import { sameRecipe, type CharacterRecipe } from '../../utils/character/recipe';
import { ChevronDownIcon, DiceIcon, ImageIcon, PersonIcon } from '../UI/Icons';
import { Button, Popover, Section, Segmented } from '../UI/kit';
import { ItemPicker, SettingRow } from './controls';

type Who = 'anyone' | 'female' | 'male';

const WHO: readonly { value: Who; label: string; hint: string }[] = [
  { value: 'anyone', label: 'Anyone', hint: 'A woman or a man' },
  { value: 'female', label: 'A woman', hint: 'Always a woman' },
  { value: 'male', label: 'A man', hint: 'Always a man' },
];

const BLEND_PARTS: readonly { value: BlendPart; label: string; hint: string }[] = [
  { value: 'person', label: 'Everything', hint: 'Face, body, colours, hair and clothes' },
  { value: 'face', label: 'Face', hint: 'The face, its ancestry, eyes, brows and skin tone' },
  { value: 'body', label: 'Body', hint: 'The build and shape below the head' },
];

/** What random people are like, kept while the tab is closed. */
const rolls: { who: Who; range: number } = { who: 'anyone', range: 0.4 };

/** `recipe` with a part of it made anew at random, as the People page is set. */
export const rollAgain = (kit: CharacterKit, recipe: CharacterRecipe, part: RollPart): CharacterRecipe => {
  const options: RollOptions = { part, range: rolls.range };
  if (rolls.who !== 'anyone') options.body = rolls.who;
  return rollRecipe(kit, recipe, options);
};

const rangeWord = (range: number): string => (range < 0.15 ? 'Ordinary' : range < 0.4 ? 'A little' : range <= 0.6 ? 'Quite' : range <= 0.85 ? 'Very' : 'Striking');

/** Someone to blend in. */
interface Other { id: string; name: string; picture: string | null; recipe: () => CharacterRecipe | null }

export interface PeopleSettingsProps {
  kit: CharacterKit;
  recipe: CharacterRecipe;
  /** Changes that share a `what` and come close together are one step to undo. */
  onChange: (recipe: CharacterRecipe, what?: string) => void;
  /** The project's other characters, to blend with. */
  others: readonly Other[];
  /** Begins to match the face to a photo. */
  onPhoto: () => void;
}

/** Where a character begins: ready-made people, random ones, and blending in someone else. */
export const PeopleSettings: React.FC<PeopleSettingsProps> = ({ kit, recipe, onChange, others, onPhoto }) => {
  const [people, setPeople] = useState<readonly ReadyPerson[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    loadReadyPeople(kit).then(
      (loaded) => { if (live) setPeople(loaded); },
      (error: unknown) => { if (live) setProblem(error instanceof Error ? error.message : 'The ready-made people could not be loaded.'); },
    );
    return () => { live = false; };
  }, [kit]);

  const [who, setWho] = useState(rolls.who);
  const [range, setRange] = useState(rolls.range);

  // Blending starts from the character as it was, for as long as nothing else changes it.
  const [part, setPart] = useState<BlendPart>('person');
  const [other, setOther] = useState<Other | null>(null);
  const [blend, setBlend] = useState<{ from: CharacterRecipe; made: CharacterRecipe; share: number } | null>(null);
  const from = blend && blend.made === recipe ? blend.from : recipe;
  const share = blend && blend.made === recipe ? blend.share : 0;
  const blendIn = (next: Other | null, nextPart: BlendPart, nextShare: number) => {
    setOther(next);
    setPart(nextPart);
    const wanted = next?.recipe();
    if (!wanted) return;
    const made = blendRecipes(kit, from, wanted, nextShare, nextPart);
    setBlend({ from, made, share: nextShare });
    if (made !== recipe) onChange(made, 'blend');
  };

  // Speech and recordings that were kept stay, whoever they are for next.
  const withTakes = (person: CharacterRecipe): CharacterRecipe => (recipe.takes.length ? { ...person, takes: recipe.takes } : person);

  const anchor = useRef<HTMLButtonElement>(null);
  const [choosing, setChoosing] = useState(false);
  const everyone: readonly Other[] = [
    ...others,
    ...people.map((person) => ({ id: person.id, name: person.name, picture: person.portrait, recipe: () => person.recipe })),
  ];

  return (
    <>
      <Section title="Someone on a photo">
        <Button icon={<ImageIcon size={13} />} onClick={onPhoto} className="w-full">Match a photo</Button>
        <p className="mt-1.5 text-2xs leading-4 text-ink-3">Shapes the face after a photo of someone and takes the colours of skin, eyes and hair from it.</p>
      </Section>
      <Section title="Ready-made people">
        {problem
          ? <p className="text-2xs leading-4 text-ink-3">{problem}</p>
          : (
            <ItemPicker
              label="Ready-made people"
              choices={people.map((person) => ({ id: person.id, label: person.name, picture: person.portrait }))}
              value={people.find((person) => sameRecipe(withTakes(person.recipe), recipe))?.id ?? null}
              onChange={(id) => {
                const person = people.find((candidate) => candidate.id === id);
                if (person) onChange(withTakes(person.recipe));
              }}
              captions
              columns={4}
            />
          )}
      </Section>
      <Section title="Random people">
        <div className="space-y-2">
          <Segmented label="Who" value={who} onChange={(next) => { rolls.who = next; setWho(next); }} options={WHO} />
          <SettingRow
            label="How unusual"
            value={range}
            min={0}
            max={1}
            shown={rangeWord(range)}
            changed={false}
            onChange={(next) => { rolls.range = next; setRange(next); }}
            onReset={() => undefined}
          />
          <Button icon={<DiceIcon size={13} />} onClick={() => onChange(rollAgain(kit, recipe, 'person'))} className="w-full">Make someone new</Button>
          <p className="text-2xs leading-4 text-ink-3">The dice by the tabs makes a new face, body, hair, teeth, tattoos or outfit alone.</p>
        </div>
      </Section>
      <Section title="Blend in someone else">
        <div className="space-y-2">
          <button
            ref={anchor}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={choosing}
            onClick={() => setChoosing((value) => !value)}
            className="flex h-9 w-full items-center gap-2 rounded bg-well pl-1 pr-2 text-left text-xs text-ink-2 transition-colors duration-75 hover:bg-white/5 hover:text-ink"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-ground">
              {other?.picture ? <img src={other.picture} alt="" draggable={false} className="h-full w-full object-cover" /> : <PersonIcon size={13} className="text-ink-3" />}
            </span>
            <span className="min-w-0 flex-1 truncate">{other?.name ?? 'Choose someone'}</span>
            <ChevronDownIcon size={12} className="shrink-0 text-ink-3" />
          </button>
          <Popover anchor={anchor} open={choosing} onClose={() => setChoosing(false)} placement="bottom-end" width={300} label="Who to blend in">
            <div className="max-h-80 overflow-y-auto p-2">
              <ItemPicker
                label="Who to blend in"
                choices={everyone.map(({ id, name, picture }) => ({ id, label: name, picture }))}
                value={other?.id ?? null}
                onChange={(id) => {
                  setChoosing(false);
                  // Someone just chosen shows at once, so there is something to slide back from.
                  blendIn(everyone.find((candidate) => candidate.id === id) ?? null, part, share || 0.5);
                }}
                captions
                columns={4}
              />
            </div>
          </Popover>
          <Segmented label="What to blend" value={part} onChange={(next) => blendIn(other, next, share)} options={BLEND_PARTS} />
          <SettingRow
            label="How much"
            value={share}
            min={0}
            max={1}
            shown={`${Math.round(share * 100)}%`}
            changed={share > 0}
            disabled={!other}
            hint={other ? undefined : 'Choose someone first'}
            onChange={(next) => blendIn(other, part, next)}
            onReset={() => blendIn(other, part, 0)}
          />
        </div>
      </Section>
    </>
  );
};
