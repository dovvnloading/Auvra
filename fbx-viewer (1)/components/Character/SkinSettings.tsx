import React, { useEffect, useRef, useState } from 'react';
import { DESIGNS, designOf, OWN_PICTURE, WORDS, type Design, type DesignGroup } from '../../utils/character/designs';
import { drawnWords } from '../../utils/character/designPictures';
import type { CharacterKit } from '../../utils/character/kit';
import { markPicture, stagePicture } from '../../utils/character/loadKit';
import { MARK_SETS } from '../../utils/character/markSets';
import { ownPicture } from '../../utils/character/ownPicture';
import type { CharacterRecipe } from '../../utils/character/recipe';
import {
  BRUSH_SIZES, DESIGN_SIZES, MOST_LAYERS, MOST_LETTERS, NO_MARKS, SUBSTANCES, movedLayer, substanceOf, withLayer,
  type MarkLayer, type Placed, type SubstanceId,
} from '../../utils/character/skinMarks';
import { LETTER_STYLES } from '../../utils/character/tattooLetters';
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, EyeIcon, EyeOffIcon, ImageIcon, MirrorIcon, PlusIcon, ResetIcon, TextIcon, TrashIcon } from '../UI/Icons';
import { Button, IconButton, Section, Segmented, TextInput } from '../UI/kit';
import { ItemPicker, SettingRow, Swatches } from './controls';
import { BodySkinGroup, ScarGroup, SkinGroup, WearGroup } from './LookSettings';
import type { HeldDesign } from './MarksByHand';
import { layerName, type SkinTab, type SkinWork } from './useSkinWork';

const TABS: readonly { value: SkinTab; label: string; hint: string }[] = [
  { value: 'designs', label: 'Tattoos', hint: 'Designs, words and pictures to put anywhere on the skin, also as scars, blood or dirt' },
  { value: 'paint', label: 'Paint', hint: 'A brush for ink, paint, scars, bruises, blood, dirt and more' },
  { value: 'over', label: 'All over', hint: 'Tone, freckles, moles, lines and scars on the face' },
];

/** Paper to show ink on. */
const PAPER = '#ece2d3';

const COLOURS: Partial<Record<SubstanceId, readonly { hex: string; label: string }[]>> = {
  ink: [
    { hex: '#15161a', label: 'Black' }, { hex: '#23304a', label: 'Blue-black' }, { hex: '#a3262a', label: 'Red' }, { hex: '#1f6b4a', label: 'Green' }, { hex: '#1f5fa8', label: 'Blue' },
    { hex: '#d9a21b', label: 'Yellow' }, { hex: '#7a3b8f', label: 'Purple' }, { hex: '#efe9e0', label: 'White' },
  ],
  paint: [
    { hex: '#c22f2f', label: 'Red' }, { hex: '#f1ece2', label: 'White' }, { hex: '#1b1a19', label: 'Black' }, { hex: '#2f6fc2', label: 'Blue' }, { hex: '#e0b421', label: 'Yellow' },
    { hex: '#3f8a4b', label: 'Green' }, { hex: '#c98a2f', label: 'Ochre' }, { hex: '#d667a0', label: 'Pink' },
  ],
  birthmark: [{ hex: '#7a3f2c', label: 'Brown' }, { hex: '#3f2a23', label: 'Dark brown' }, { hex: '#93323f', label: 'Port wine' }, { hex: '#4d5a68', label: 'Blue-grey' }],
  dirt: [{ hex: '#4a3522', label: 'Mud' }, { hex: '#161514', label: 'Soot' }, { hex: '#8c7a5e', label: 'Dust' }, { hex: '#7a4326', label: 'Clay' }],
};

/** What a design can be put on the skin as. */
const MADE_OF: readonly SubstanceId[] = ['ink', 'paint', 'scar', 'cut', 'burn', 'pale', 'blood', 'dirt'];

const percent = (value: number): string => `${Math.round(value * 100)}%`;
const millimetres = (size: number): string => `${size < 10 ? Math.round(size * 10) / 10 : Math.round(size)} mm`;

const chip = (chosen: boolean): string => `h-6 rounded px-2 text-2xs transition-colors duration-75 disabled:pointer-events-none disabled:opacity-40 ${chosen ? 'bg-accent/20 text-accent' : 'bg-well text-ink-2 hover:bg-white/5 hover:text-ink'}`;

/** A size from least to most, finer among the small ones. */
const SizeRow: React.FC<{ label: string; value: number; limits: { min: number; max: number }; usual: number; onChange: (size: number) => void; hint?: string }> = ({ label, value, limits, usual, onChange, hint }) => (
  <SettingRow
    label={label}
    hint={hint}
    value={Math.log(value)}
    min={Math.log(limits.min)}
    max={Math.log(limits.max)}
    step={0.005}
    shown={millimetres(value)}
    changed={Math.abs(value / usual - 1) > 0.01}
    onChange={(next) => { const size = Math.exp(next); onChange(size < 10 ? Math.round(size * 10) / 10 : Math.round(size)); }}
    onReset={() => onChange(usual)}
  />
);

/** Words in one of the alphabets, as they will be on the skin. */
const WordsPicture: React.FC<{ words: string; letters: string; className?: string }> = ({ words, letters, className }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    drawnWords(words, letters).then((picture) => {
      if (!live || !canvas.current) return;
      canvas.current.width = picture.width;
      canvas.current.height = picture.height;
      canvas.current.getContext('2d')!.putImageData(picture, 0, 0);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [letters, words]);
  return <canvas ref={canvas} aria-hidden className={`object-contain mix-blend-multiply ${className ?? ''}`} />;
};

/** A design on paper. */
const DesignPicture: React.FC<{ placed: Pick<Placed, 'design' | 'words' | 'letters' | 'picture'>; className?: string }> = ({ placed: { design, words, letters, picture }, className = '' }) => {
  const url = design === OWN_PICTURE ? picture : markPicture(design);
  return (
    <span style={{ background: PAPER }} className={`flex items-center justify-center overflow-hidden rounded-sm ${className}`}>
      {design === WORDS ? <WordsPicture words={words || 'Aa'} letters={letters} className="h-full w-full p-0.5" /> : url && (
        <img src={url} alt="" draggable={false} loading="lazy" className={`h-full w-full object-contain mix-blend-multiply ${designOf(design)?.band ? 'p-0' : 'p-1'}`} />
      )}
    </span>
  );
};

type Group = DesignGroup | 'words' | 'own' | 'sets';
const GROUPS: readonly DesignGroup[] = [...new Set(DESIGNS.map(({ group }) => group))];

/** Kept while the page is closed. */
const last: { group: Group; words: string; letters: string } = { group: 'Classic', words: '', letters: LETTER_STYLES[0].id };

const fresh = (design: string, change: Partial<Placed> = {}): Placed => ({
  design, at: [0, 0, 0], size: designOf(design)?.size ?? 90, turn: 0, colours: [], flip: false, both: false, words: '', letters: '', picture: null, ...change,
});

/** How a design lies on the skin and what it is made of: of the one about to be put on, or the one picked. */
const DesignSettings: React.FC<{ design: HeldDesign; title: string; note?: string; onChange: (change: Partial<HeldDesign>, what: string) => void }> = ({ design: { kind, strength, placed }, title, note, onChange }) => {
  const own = designOf(placed.design);
  const colours = COLOURS[kind];
  const set = (change: Partial<Placed>, what: string) => onChange({ placed: { ...placed, ...change } }, what);
  const usual = own?.size ?? 90;
  return (
    <Section
      title={title}
      actions={(
        <span className="flex items-center gap-1">
          <button type="button" aria-pressed={placed.flip} onClick={() => set({ flip: !placed.flip }, 'flip')} className={`flex items-center gap-1.5 ${chip(placed.flip)}`}><MirrorIcon size={12} />Flip</button>
          <button type="button" aria-pressed={placed.both} title="Puts the same on the other side of the body" onClick={() => set({ both: !placed.both }, 'both')} className={chip(placed.both)}>Both sides</button>
        </span>
      )}
    >
      {note && <p className="mb-2 text-2xs leading-4 text-ink-3">{note}</p>}
      <div className="space-y-2">
        <SizeRow label={own?.band ? 'Height' : 'Width'} value={placed.size} limits={DESIGN_SIZES} usual={usual} onChange={(size) => set({ size }, 'size')} />
        <SettingRow label={own?.band ? 'Tilt' : 'Turn'} value={placed.turn} min={-180} max={180} step={1} shown={`${Math.round(placed.turn)}°`} changed={placed.turn !== 0} onChange={(turn) => set({ turn }, 'turn')} onReset={() => set({ turn: 0 }, 'turn')} />
        <SettingRow label="Strength" value={strength} min={0.05} max={1} shown={percent(strength)} changed={strength !== 1} hint={kind === 'ink' ? 'Fades it, as old tattoos do' : undefined} onChange={(next) => onChange({ strength: next }, 'strength')} onReset={() => onChange({ strength: 1 }, 'strength')} />
      </div>
      <h4 className="mb-1 mt-3 text-2xs text-ink-3">Made of</h4>
      <div role="group" aria-label="Made of" className="flex flex-wrap gap-1">
        {MADE_OF.map((id) => <button key={id} type="button" aria-pressed={kind === id} title={substanceOf(id).hint} onClick={() => onChange({ kind: id, placed: { ...placed, colours: [] } }, 'kind')} className={chip(kind === id)}>{substanceOf(id).label}</button>)}
      </div>
      {colours && (
        <>
          <h4 className="mb-1 mt-3 text-2xs text-ink-3">Colour</h4>
          <div className="flex flex-wrap items-center gap-2">
            {/* Dirt has no colours but one of its own. */}
            {kind !== 'dirt' && <button type="button" aria-pressed={!placed.colours[0]} onClick={() => set({ colours: [] }, 'colour')} className={chip(!placed.colours[0])}>As drawn</button>}
            <Swatches label="Colour" colours={colours} value={placed.colours[0] ?? (kind === 'dirt' ? colours[0].hex : null)} onChange={(hex) => set({ colours: [hex] }, 'colour')} />
          </div>
        </>
      )}
    </Section>
  );
};

interface TabProps { kit: CharacterKit; work: SkinWork }

/** Sets of marks that go on together. */
const ReadyMade: React.FC<TabProps & { group: 'tattoos' | 'marks' }> = ({ kit, work, group }) => (
  <>
    <div role="group" aria-label="Ready-made" className="flex flex-wrap gap-1">
      {MARK_SETS.filter((set) => set.group === group).map(({ id, label, hint, make }) => (
        <button key={id} type="button" title={hint} disabled={work.marks.length >= MOST_LAYERS - 8} onClick={() => { work.hold(null); work.change([...work.marks, ...make(kit)], null); }} className={chip(false)}>{label}</button>
      ))}
    </div>
    <p className="mt-2 text-2xs leading-4 text-ink-3">Goes on over what is there. Everything in it can be moved and changed.</p>
  </>
);

const DesignsTab: React.FC<TabProps> = ({ kit, work }) => {
  const { marks, held, hold, picked, change } = work;
  const on = picked !== null && marks[picked].placed ? marks[picked] as MarkLayer & { placed: Placed } : null;
  const [group, setGroupNow] = useState<Group>(last.group);
  const [words, setWordsNow] = useState(last.words);
  const [letters, setLettersNow] = useState(last.letters);
  const [problem, setProblem] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const setGroup = (next: Group) => {
    last.group = next;
    setGroupNow(next);
    setProblem(null);
    if (next !== 'words' && held?.placed.design === WORDS) hold(null);
  };
  const like = held ?? on;
  /** Takes up a design, set as the last one was where that makes sense for it. */
  const take = (design: string, more: Partial<Placed> = {}) => {
    const own = designOf(design);
    hold({ kind: own?.kind ?? 'ink', strength: 1, placed: fresh(design, { both: like?.placed.both ?? false, ...more }) });
  };
  const writing = on?.placed.design === WORDS ? on : null;
  const [shownWords, shownLetters] = writing ? [writing.placed.words, writing.placed.letters || LETTER_STYLES[0].id] : [words, letters];
  const write = (nextWords: string, nextLetters: string) => {
    last.words = nextWords;
    last.letters = nextLetters;
    setWordsNow(nextWords);
    setLettersNow(nextLetters);
    if (writing) {
      // Words taken away altogether take the tattoo with them.
      change(withLayer(marks, picked!, nextWords.trim() ? { placed: { ...writing.placed, words: nextWords, letters: nextLetters } } : null), nextWords.trim() ? picked : null, `${picked} words`);
    } else hold(nextWords.trim() ? { kind: held?.kind ?? 'ink', strength: held?.strength ?? 1, placed: { ...(held?.placed.design === WORDS ? held.placed : fresh(WORDS)), words: nextWords, letters: nextLetters } } : null);
  };
  const chosen = held?.placed.design ?? on?.placed.design ?? null;

  return (
    <>
      <Section>
        <div role="group" aria-label="Kind of design" className="mb-2 flex flex-wrap gap-1">
          <button type="button" aria-pressed={group === 'sets'} onClick={() => setGroup('sets')} className={chip(group === 'sets')}>Ready-made</button>
          {GROUPS.map((name) => <button key={name} type="button" aria-pressed={group === name} onClick={() => setGroup(name)} className={chip(group === name)}>{name}</button>)}
          <button type="button" aria-pressed={group === 'words'} onClick={() => setGroup('words')} className={`flex items-center gap-1.5 ${chip(group === 'words')}`}><TextIcon size={11} />Words</button>
          <button type="button" aria-pressed={group === 'own'} onClick={() => setGroup('own')} className={`flex items-center gap-1.5 ${chip(group === 'own')}`}><ImageIcon size={11} />Your picture</button>
        </div>
        {group === 'sets' ? <ReadyMade kit={kit} work={work} group="tattoos" /> : group === 'words' ? (
          <div className="space-y-2">
            <TextInput value={shownWords} maxLength={MOST_LETTERS} placeholder="Write something" aria-label="Words" onChange={(event) => write(event.target.value, shownLetters)} />
            <div role="group" aria-label="Letters" className="space-y-1">
              {LETTER_STYLES.map(({ id, label }) => (
                <button key={id} type="button" aria-pressed={shownLetters === id} aria-label={label} title={label} onClick={() => write(shownWords, id)} className={`block w-full rounded-sm p-px transition-colors duration-75 ${shownLetters === id ? 'bg-accent' : 'bg-line hover:bg-ink-3'}`}>
                  <span style={{ background: PAPER }} className="flex h-11 items-center justify-center overflow-hidden rounded-sm px-3 py-1.5"><WordsPicture words={shownWords.trim() || label} letters={id} className="max-h-full max-w-full" /></span>
                </button>
              ))}
            </div>
          </div>
        ) : group === 'own' ? (
          <div className="space-y-2">
            <input
              ref={file}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(event) => {
                const [given] = event.target.files ?? [];
                event.target.value = '';
                if (!given) return;
                setProblem(null);
                ownPicture(given).then((picture) => take(OWN_PICTURE, { picture }), (error: unknown) => setProblem(error instanceof Error ? error.message : 'The picture could not be read.'));
              }}
            />
            <Button icon={<ImageIcon size={13} />} onClick={() => file.current?.click()} className="w-full">Choose a picture</Button>
            <p className="text-2xs leading-4 text-ink-3">White is left as skin. In a picture with a clear background, only what is clear is.</p>
            {problem && <p role="alert" className="text-2xs leading-4 text-bad">{problem}</p>}
          </div>
        ) : (
          <div role="group" aria-label={group} className="grid grid-cols-4 gap-1">
            {DESIGNS.filter((design: Design) => design.group === group).map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={chosen === id}
                aria-label={label}
                title={label}
                onClick={() => (held?.placed.design === id ? hold(null) : take(id))}
                className={`rounded-sm p-0.5 transition-colors duration-75 ${chosen === id ? 'bg-accent' : 'hover:bg-ink-3'}`}
              >
                <DesignPicture placed={fresh(id)} className="aspect-square w-full" />
              </button>
            ))}
          </div>
        )}
      </Section>
      {held && <DesignSettings design={held} title="Ready to put on" note="Click on the skin to put it there. Hold Shift to put on more than one." onChange={(next) => hold({ ...held, ...next })} />}
      {!held && on && <DesignSettings design={on} title={layerName(on)} onChange={(next, what) => change(withLayer(marks, picked!, next), picked, `${picked} ${what}`)} />}
    </>
  );
};

const PaintTab: React.FC<{ work: SkinWork }> = ({ work }) => {
  const { marks, brush, setBrush, picked } = work;
  const usual = substanceOf(brush.kind);
  const colours = COLOURS[brush.kind];
  const canRub = marks.some(({ placed, hidden }) => !placed && !hidden);
  return (
    <>
      <Section title="Paint with">
        <ItemPicker label="Paint with" columns={6} captions choices={SUBSTANCES.map(({ id, label }) => ({ id, label, picture: stagePicture('paints', id) }))} value={brush.kind} onChange={(id) => setBrush({ kind: id as SubstanceId })} />
      </Section>
      <Section title="Brush">
        <div className="space-y-2">
          <Segmented
            label="What the brush does"
            value={brush.rub ? 'rub' : 'paint'}
            onChange={(next) => setBrush({ rub: next === 'rub' })}
            options={[{ value: 'paint', label: 'Paint', hint: 'X changes between the two' }, { value: 'rub', label: 'Rub out', hint: 'Takes away what was painted, on the layer picked below. X changes between the two', disabled: !canRub }]}
            className="!flex [&>button]:flex-1"
          />
          {colours && !brush.rub && <Swatches label="Colour" colours={colours} value={brush.colour} onChange={(colour) => setBrush({ colour })} />}
          <SizeRow label="Size" hint="[ and ] make it smaller and larger" value={brush.size} limits={BRUSH_SIZES} usual={usual.size} onChange={(size) => setBrush({ size })} />
          <SettingRow label="Soft edge" value={brush.soft} min={0} max={1} shown={percent(brush.soft)} changed={brush.soft !== usual.soft} onChange={(soft) => setBrush({ soft })} onReset={() => setBrush({ soft: usual.soft })} />
          <SettingRow label="Strength" value={brush.flow} min={0.05} max={1} shown={percent(brush.flow)} changed={brush.flow !== usual.flow} onChange={(flow) => setBrush({ flow })} onReset={() => setBrush({ flow: usual.flow })} />
          <label className="flex items-center gap-1.5 text-2xs text-ink-2">
            <input type="checkbox" checked={brush.both} onChange={(event) => setBrush({ both: event.target.checked })} />
            Paint both sides of the body
          </label>
        </div>
        <p className="mt-2 text-2xs leading-4 text-ink-3">
          {picked !== null && marks[picked].kind === brush.kind ? `Painting on ${layerName(marks[picked]).toLowerCase()}. ` : 'The next stroke starts a new layer. '}Hold Shift for a straight line.
        </p>
      </Section>
    </>
  );
};

/** A picture of what a layer is. */
const LayerPicture: React.FC<{ layer: MarkLayer }> = ({ layer: { kind, placed } }) => {
  if (placed) return <DesignPicture placed={placed} className="h-7 w-7 shrink-0" />;
  const url = stagePicture('paints', kind);
  return <span className="flex h-7 w-7 shrink-0 overflow-hidden rounded-sm bg-well">{url && <img src={url} alt="" draggable={false} className="h-full w-full object-cover" />}</span>;
};

/** All that was put on the skin, the topmost first. */
const Layers: React.FC<{ work: SkinWork; onLook: (at: number) => void }> = ({ work, onLook }) => {
  const { marks, picked, pick, hold, change } = work;
  const [naming, setNaming] = useState<number | null>(null);
  const move = (at: number, by: number) => change(movedLayer(marks, at, at + by), at + by);
  const layer = picked === null ? null : marks[picked];
  return (
    <Section
      title="On the skin"
      actions={(
        <span className="flex items-center">
          {layer && !layer.placed && <IconButton label="Paint the next stroke on a new layer" onClick={() => pick(null)}><PlusIcon size={12} /></IconButton>}
          {marks.length > 0 && <IconButton label="Take everything off" onClick={() => { hold(null); change(NO_MARKS, null); }}><ResetIcon size={12} /></IconButton>}
        </span>
      )}
    >
      {marks.length === 0 && <p className="text-2xs leading-4 text-ink-3">Nothing yet. What you put on is listed here.</p>}
      {marks.length > 0 && (
        <ul className="-mx-1 space-y-px">
          {marks.map((one, index) => ({ one, index })).reverse().map(({ one, index }) => {
            const chosen = index === picked;
            const name = layerName(one);
            return (
              <li key={index} className={`flex h-9 items-center gap-2 rounded pl-1 pr-1 transition-colors duration-75 ${chosen ? 'bg-accent/15 text-ink' : 'text-ink-2 hover:bg-white/5 hover:text-ink'} ${one.hidden ? 'opacity-60' : ''}`}>
                {naming === index ? (
                  <>
                    <LayerPicture layer={one} />
                    <TextInput
                      autoFocus
                      defaultValue={one.name ?? ''}
                      placeholder={layerName({ ...one, name: null })}
                      maxLength={40}
                      aria-label="Name"
                      onFocus={(event) => event.target.select()}
                      onBlur={(event) => {
                        setNaming(null);
                        const next = event.target.value.trim() || null;
                        if (next !== one.name) change(withLayer(marks, index, { name: next }), index);
                      }}
                      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                      className="!h-6"
                    />
                  </>
                ) : (
                  <button type="button" aria-pressed={chosen} title="Click to work on it, double-click to name it" onClick={() => { pick(index); onLook(index); }} onDoubleClick={() => setNaming(index)} className="flex h-full min-w-0 flex-1 items-center gap-2 text-left">
                    <LayerPicture layer={one} />
                    <span className="min-w-0 flex-1 truncate text-xs">{name}</span>
                  </button>
                )}
                {chosen && (
                  <>
                    <IconButton label="Move it over the next" disabled={index === marks.length - 1} onClick={() => move(index, 1)}><ArrowUpIcon size={12} /></IconButton>
                    <IconButton label="Move it under the one below" disabled={index === 0} onClick={() => move(index, -1)}><ArrowDownIcon size={12} /></IconButton>
                    {one.placed && <IconButton label="Put on another like it" onClick={() => hold({ kind: one.kind, strength: one.strength, placed: one.placed! })}><CopyIcon size={12} /></IconButton>}
                  </>
                )}
                <IconButton label={one.hidden ? `Show ${name}` : `Hide ${name}`} active={one.hidden} onClick={() => change(withLayer(marks, index, { hidden: !one.hidden }), picked)}>{one.hidden ? <EyeOffIcon size={12} /> : <EyeIcon size={12} />}</IconButton>
                <IconButton label={`Take off ${name}`} onClick={() => change(withLayer(marks, index, null), picked === null || picked === index ? null : picked > index ? picked - 1 : picked)}><TrashIcon size={12} /></IconButton>
              </li>
            );
          })}
        </ul>
      )}
      {layer && !layer.placed && (
        <div className="mt-2">
          <SettingRow label={`Strength of ${layerName(layer).toLowerCase()}`} value={layer.strength} min={0} max={1} shown={percent(layer.strength)} changed={layer.strength !== 1} onChange={(strength) => change(withLayer(marks, picked!, { strength }), picked, `${picked} strength`)} onReset={() => change(withLayer(marks, picked!, { strength: 1 }), picked)} />
        </div>
      )}
    </Section>
  );
};

const TONE_WORDS = ['Very light', 'Light', 'Medium', 'Dark', 'Very dark'] as const;
const toneWord = (tone: number): string => TONE_WORDS[tone < 0.15 ? 0 : tone < 0.4 ? 1 : tone <= 0.6 ? 2 : tone <= 0.85 ? 3 : 4];

export interface SkinSettingsProps {
  kit: CharacterKit;
  recipe: CharacterRecipe;
  onChange: (recipe: CharacterRecipe) => void;
  work: SkinWork;
  /** Turns the view to a layer. */
  onLook: (at: number) => void;
}

/** The character's skin: tattoos, what is painted on it, and what it is like all over. */
export const SkinSettings: React.FC<SkinSettingsProps> = ({ kit, recipe, onChange, work, onLook }) => {
  const [open, setOpen] = useState({ skin: true, body: true, wear: false, scars: true });
  return (
    <>
      <div className="border-b border-line p-2">
        <Segmented label="Work on" value={work.tab} onChange={work.setTab} options={TABS} className="!flex [&>button]:flex-1" />
      </div>
      {work.tab === 'designs' && <DesignsTab kit={kit} work={work} />}
      {work.tab === 'paint' && <PaintTab work={work} />}
      {work.tab !== 'over' && <Layers work={work} onLook={onLook} />}
      {work.tab === 'paint' && <Section title="Ready-made"><ReadyMade kit={kit} work={work} group="marks" /></Section>}
      {work.tab === 'over' && (
        <>
          <Section title="Colour">
            <SettingRow label="Tone" value={recipe.skinTone} min={0} max={1} shown={toneWord(recipe.skinTone)} changed={false} onChange={(skinTone) => onChange({ ...recipe, skinTone })} onReset={() => undefined} />
          </Section>
          <SkinGroup recipe={recipe} onChange={onChange} open={open.skin} onToggle={() => setOpen((now) => ({ ...now, skin: !now.skin }))} />
          <BodySkinGroup recipe={recipe} onChange={onChange} open={open.body} onToggle={() => setOpen((now) => ({ ...now, body: !now.body }))} />
          <WearGroup recipe={recipe} onChange={onChange} open={open.wear} onToggle={() => setOpen((now) => ({ ...now, wear: !now.wear }))} />
          <ScarGroup recipe={recipe} onChange={onChange} open={open.scars} onToggle={() => setOpen((now) => ({ ...now, scars: !now.scars }))} />
        </>
      )}
    </>
  );
};
