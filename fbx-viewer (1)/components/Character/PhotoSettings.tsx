import React, { useState } from 'react';
import { ageInYears, ageSetting } from '../../utils/character/body';
import type { CharacterKit } from '../../utils/character/kit';
import type { Smile } from '../../utils/character/photoMatch';
import type { PhotoView } from '../../utils/character/photoPoints';
import { ColourField } from '../UI/ColourPicker';
import { CrossIcon, EyedropperIcon, ImageIcon } from '../UI/Icons';
import { Button, IconButton, Section, Segmented } from '../UI/kit';
import { Labelled, SettingRow } from './controls';
import { Beards, HairStyles } from './LookSettings';
import { PhotoChooser } from './PhotoBoard';
import type { ColourPart, PhotoWork } from './usePhotoMatch';

type Kind = 'female' | 'male';
const KINDS: readonly { value: Kind; label: string; hint: string }[] = [
  { value: 'female', label: 'A woman', hint: 'Starts from a woman’s head' },
  { value: 'male', label: 'A man', hint: 'Starts from a man’s head' },
];

const SMILES: readonly { value: Smile; label: string; hint: string }[] = [
  { value: 'calm', label: 'Calm', hint: 'What the marks show is the shape of the face' },
  { value: 'smiling', label: 'Smiling or talking', hint: 'What the mouth does on the photo is kept out of the shape of the face' },
];

const VIEWS: readonly { view: PhotoView; title: string; empty: string }[] = [
  { view: 'front', title: 'From the front', empty: 'Choose a photo' },
  { view: 'side', title: 'From the side', empty: 'Add one if there is' },
];

const PARTS: readonly { part: ColourPart; label: string }[] = [
  { part: 'skin', label: 'Skin' },
  { part: 'eyes', label: 'Eyes' },
  { part: 'brows', label: 'Brows' },
  { part: 'hair', label: 'Hair' },
];

const [YOUNGEST, OLDEST] = [16, 90];

/** One of the two photos: shown small, to go to by a click, or a place to drop one. */
const PhotoTile: React.FC<{ work: PhotoWork; view: PhotoView; title: string; empty: string }> = ({ work, view, title, empty }) => {
  const [dropping, setDropping] = useState(false);
  const photo = work.photos[view];
  const chosen = work.view === view;
  return (
    <div
      onDragOver={(event) => { event.preventDefault(); setDropping(true); }}
      onDragLeave={() => setDropping(false)}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setDropping(false);
        const [file] = event.dataTransfer.files;
        if (file) work.open(file, view);
      }}
      className="min-w-0"
    >
      <div className={`relative flex h-32 items-center justify-center overflow-hidden rounded bg-well ${dropping || (chosen && photo) ? 'ring-1 ring-accent' : ''}`}>
        {photo ? (
          <>
            <button type="button" aria-pressed={chosen} aria-label={`Show the photo ${title.toLowerCase()}`} onClick={() => work.look(view)} className="h-full w-full">
              <img src={photo.url} alt="" draggable={false} className="h-full w-full object-contain" />
            </button>
            <IconButton label="Remove this photo" onClick={() => work.remove(view)} className="!absolute right-1 top-1 bg-ground/80"><CrossIcon size={12} /></IconButton>
          </>
        ) : view === 'side' && !work.photos.front ? <ImageIcon size={18} className="text-ink-3 opacity-50" /> : <PhotoChooser size="sm" label={empty} onFile={(file) => work.open(file, view)} />}
      </div>
      <p className="mt-1 text-2xs text-ink-3">{title}</p>
    </div>
  );
};

export interface PhotoSettingsProps {
  kit: CharacterKit;
  work: PhotoWork;
  /** Goes on with the face found; `onLeave` with the one there was. */
  onKeep: () => void;
  onLeave: () => void;
}

/** What is known about whoever is on the photo, and what is taken from it. */
export const PhotoSettings: React.FC<PhotoSettingsProps> = ({ kit, work, onKeep, onLeave }) => {
  const { recipe } = work;
  const years = Math.round(ageInYears(recipe.macros.age));
  const front = work.photos.front !== null;
  const matched = work.off !== null;
  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5">
        <h2 className="min-w-0 flex-1 truncate text-xs font-semibold text-ink">Match a photo</h2>
        <Button size="sm" onClick={onLeave}>Cancel</Button>
        <Button size="sm" variant="primary" disabled={!matched} onClick={onKeep}>Use this face</Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Section title="Photos">
          <div className="grid grid-cols-2 gap-2">
            {VIEWS.map((tile) => <PhotoTile key={tile.view} work={work} {...tile} />)}
          </div>
          <p className="mt-2 text-2xs leading-4 text-ink-3">
            Best is a sharp photo taken from a few steps away, in even light. One from the side shows how far the nose and chin stand out. Photos stay on this computer and are not saved with the character.
          </p>
          {work.note && <p role={work.note.bad ? 'alert' : 'status'} className={`mt-1.5 text-2xs leading-4 ${work.note.bad ? 'text-bad' : 'text-ink'}`}>{work.note.text}</p>}
        </Section>

        <Section title="Who it is">
          <div className="space-y-2">
            <Segmented label="Who it is" value={recipe.macros.gender < 0.5 ? 'female' : 'male'} onChange={(kind) => work.setBase((base) => ({ ...base, ...(kind === 'female' && { beard: null, skin: { ...base.skin, stubble: 0 } }), macros: { ...base.macros, gender: kind === 'female' ? 0 : 1 } }))} options={KINDS} />
            <SettingRow
              label="Age"
              value={years}
              min={YOUNGEST}
              max={OLDEST}
              step={1}
              shown={`${years} years`}
              changed={false}
              onChange={(next) => work.setBase((base) => ({ ...base, macros: { ...base.macros, age: ageSetting(next) } }))}
              onReset={() => undefined}
            />
          </div>
        </Section>

        <Section title="The face on the photo">
          <div className="space-y-2">
            <Segmented label="The face on the photo" value={work.smile} onChange={work.setSmile} options={SMILES} disabled={!front} />
            <label className={`flex items-center gap-2 text-xs text-ink-2 ${front ? '' : 'opacity-40'}`} title="Off, both sides of the face are made alike, halfway between them">
              <input type="checkbox" checked={work.uneven} disabled={!front} onChange={(event) => work.setUneven(event.target.checked)} />
              Follow what differs between the left and the right side
            </label>
          </div>
        </Section>

        <Section title="Marks">
          <p className="text-2xs leading-4 text-ink-3">Drag a mark to where its name says. Arrow keys move it bit by bit, and Delete leaves out one that cannot be seen. Turn the wheel to look closer.</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Button size="sm" disabled={!work.photos.front || work.finding || work.view !== 'front'} onClick={work.find}>Find them again</Button>
            <Button size="sm" disabled={!work.photos[work.view] || work.finding} onClick={() => work.start({ kind: 'place', view: work.view, spots: [] })}>
              {work.view === 'front' ? 'Show where eyes and mouth are' : 'Show where eye, nose and chin are'}
            </Button>
          </div>
          {matched && <p className="mt-2 text-2xs text-ink-2">The face is {work.off!.toFixed(1)} mm from its marks on average.</p>}
        </Section>

        <Section title="Colours from the photo">
          <div className="space-y-1">
            {PARTS.map(({ part, label }) => {
              const { hex, used } = work.colours[part];
              const picking = work.task?.kind === 'colour' && work.task.part === part;
              return (
                <Labelled key={part} label={label}>
                  <input type="checkbox" aria-label={`Take the colour of the ${label.toLowerCase()} from the photo`} checked={used} disabled={!hex} onChange={(event) => work.takeColour(part, event.target.checked)} />
                  {hex
                    ? <ColourField value={hex} onChange={(next) => work.setColour(part, next.toLowerCase())} label={`${label} on the photo`} disabled={!used} />
                    : <span className="text-2xs text-ink-3">{front && matched ? 'Not made out' : 'Nothing yet'}</span>}
                  <span className="flex-1" />
                  <IconButton label="Take it from a place on the photo" active={picking} disabled={!front || !matched || work.view !== 'front'} onClick={() => work.start(picking ? null : { kind: 'colour', part })}><EyedropperIcon size={13} /></IconButton>
                </Labelled>
              );
            })}
          </div>
          <p className="mt-2 text-2xs leading-4 text-ink-3">Light changes colours, so look at them on the character.</p>
        </Section>

        <Section title="Hair most like it">
          <HairStyles kit={kit} recipe={recipe} onChange={({ hair }) => work.setBase((base) => ({ ...base, hair }))} columns={4} />
        </Section>
        <Section title="Facial hair most like it">
          <Beards recipe={recipe} onChange={({ beard }) => work.setBase((base) => ({ ...base, beard }))} columns={4} />
        </Section>
      </div>
    </div>
  );
};
