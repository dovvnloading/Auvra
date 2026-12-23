import React from 'react';
import {
  BUILD_PRESETS, PICTURE_SIZES, presetOf, type BuildPreset, type FaceMoves, type MeshDetail, type ModelBuild, type ModelFacts, type PictureSize,
} from '../../utils/character/modelBuild';
import { CheckIcon, CrossIcon, TrianglesIcon } from '../UI/Icons';
import { IconButton, Segmented, Spinner, type SegmentedOption } from '../UI/kit';
import { Labelled } from './controls';

/** How light a character's model is made: three ready answers, and every choice there is. */

export const PRESET_LABELS: Readonly<Record<BuildPreset, string>> = { close: 'Close-up', game: 'Game', crowd: 'Crowd' };

const PRESETS: readonly { id: BuildPreset; text: string }[] = [
  { id: 'close', text: 'All there is. For cutscenes and faces that fill the screen.' },
  { id: 'game', text: 'Looks the same from an arm’s length, at half the size. For most characters.' },
  { id: 'crowd', text: 'Drawn as skin, hair and the rest. For many at once, a few steps away or farther.' },
];

const DETAILS: readonly SegmentedOption<MeshDetail>[] = [
  { value: 'full', label: 'Full', hint: 'Every triangle: 85,000 to 135,000' },
  { value: 'high', label: 'High', hint: 'Less than half of them' },
  { value: 'medium', label: 'Medium', hint: 'About a fifth of them' },
  { value: 'low', label: 'Low', hint: 'Fewer than a tenth of them' },
];
const PICTURES: readonly SegmentedOption<`${PictureSize}`>[] = PICTURE_SIZES.map((size) => ({ value: `${size}` as const, label: `${size}`, hint: `Its largest picture is ${size} by ${size}` }));
const FACES: readonly SegmentedOption<FaceMoves>[] = [
  { value: 'all', label: 'All', hint: 'Every shape: expressions, face tracking and speech' },
  { value: 'talk', label: 'Speech', hint: 'Speaks and blinks' },
  { value: 'blink', label: 'Blinks', hint: 'Blinks and opens its mouth' },
  { value: 'none', label: 'None', hint: 'The face holds still' },
];

const Tick: React.FC<{ label: string; hint: string; checked: boolean; onChange: (checked: boolean) => void }> = ({ label, hint, checked, onChange }) => (
  <label className="flex items-start gap-2 text-2xs text-ink-2">
    <input type="checkbox" className="mt-0.5" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    <span>{label}<span className="block text-ink-3">{hint}</span></span>
  </label>
);

export const QualitySettings: React.FC<{
  build: ModelBuild;
  onChange: (build: ModelBuild) => void;
  /** Whether a downloaded file has lighter versions of its meshes in it too. */
  distance: boolean;
  onDistance: (distance: boolean) => void;
}> = ({ build, onChange, distance, onDistance }) => {
  const preset = presetOf(build);
  return (
    <>
      <div role="radiogroup" aria-label="Quality" className="flex flex-col gap-1 p-2">
        {PRESETS.map(({ id, text }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={preset === id}
            onClick={() => onChange(BUILD_PRESETS[id])}
            className={`flex items-start gap-2 rounded px-2 py-1.5 text-left ${preset === id ? 'bg-accent/15' : 'hover:bg-white/5'}`}
          >
            <span className="mt-0.5 flex h-3 w-3 shrink-0 items-center justify-center text-accent">{preset === id && <CheckIcon size={12} />}</span>
            <span className="min-w-0">
              <span className="block text-xs text-ink">{PRESET_LABELS[id]}</span>
              <span className="block text-2xs text-ink-3">{text}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-2 border-t border-line p-3">
        <Labelled label="Triangles"><Segmented label="Triangles" value={build.detail} onChange={(detail) => onChange({ ...build, detail })} options={DETAILS} /></Labelled>
        <Labelled label="Pictures"><Segmented label="Pictures" value={`${build.pictures}`} onChange={(size) => onChange({ ...build, pictures: Number(size) as PictureSize })} options={PICTURES} /></Labelled>
        <Labelled label="Face"><Segmented label="Face" value={build.face} onChange={(face) => onChange({ ...build, face })} options={FACES} /></Labelled>
        <Tick label="Pieces joined together" hint="Drawn in three goes, not a dozen. Hair and eyes lose a little of their sheen." checked={build.joined} onChange={(joined) => onChange({ ...build, joined })} />
        <Tick label="With its movements" hint="Waiting, looking round, talking, walking and running, and its own takes." checked={build.movements} onChange={(movements) => onChange({ ...build, movements })} />
      </div>
      <div className="border-t border-line p-3">
        <Tick label="Lighter versions in the download" hint="For other tools, to swap in with distance. This editor makes its own." checked={distance} onChange={onDistance} />
      </div>
    </>
  );
};

const counted = (count: number, one: string, many: string): string => `${count.toLocaleString('en')} ${count === 1 ? one : many}`;

/** Over the stage while the made model stands on it: what the model came to. */
export const MadeBar: React.FC<{
  build: ModelBuild;
  onBuild: (build: ModelBuild) => void;
  facts: ModelFacts | null;
  making: boolean;
  problem: string | null;
  lines: boolean;
  onLines: () => void;
  onClose: () => void;
}> = ({ build, onBuild, facts, making, problem, lines, onLines, onClose }) => (
  <div className="absolute left-2 top-2 flex items-start gap-2 rounded bg-ground/80 py-1.5 pl-2.5 pr-1 text-2xs">
    <div role="status" className="flex min-w-0 flex-col gap-1">
      <p className="flex h-5 items-center gap-1.5 text-ink">
        {making && <Spinner className="text-accent" />}
        {problem ?? (making ? 'Making the model' : 'As it will be saved')}
      </p>
      <Segmented<BuildPreset | 'own'> label="Quality" value={presetOf(build) ?? 'own'} onChange={(id) => id !== 'own' && onBuild(BUILD_PRESETS[id])} options={PRESETS.map(({ id, text }) => ({ value: id, label: PRESET_LABELS[id], hint: text }))} />
      {facts && (
        <dl className={`grid grid-cols-[auto_auto] gap-x-3 tabular-nums text-ink-2 ${making ? 'opacity-50' : ''}`}>
          <dt className="text-ink-3">Triangles</dt><dd>{facts.triangles.toLocaleString('en')}</dd>
          <dt className="text-ink-3">Drawn as</dt><dd>{counted(facts.pieces, 'piece', 'pieces')}</dd>
          <dt className="text-ink-3">Pictures</dt><dd>{facts.pictures}, up to {facts.widest}</dd>
          <dt className="text-ink-3">Face shapes</dt><dd>{facts.shapes || 'None'}</dd>
          <dt className="text-ink-3">Movements</dt><dd>{facts.movements || 'None'}</dd>
          <dt className="text-ink-3">File</dt><dd>{(facts.bytes / 1048576).toFixed(1)} MB</dd>
        </dl>
      )}
    </div>
    <div className="flex flex-col">
      <IconButton label="Back to the character" onClick={onClose}><CrossIcon size={13} /></IconButton>
      <IconButton label="Show its triangles" active={lines} disabled={!facts} onClick={onLines}><TrianglesIcon size={14} /></IconButton>
    </div>
  </div>
);
