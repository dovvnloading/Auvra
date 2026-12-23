import React, { useRef, useState } from 'react';
import { FACE_PARTS, FACE_SHAPES, SPEECH_SHAPES } from '../../runtime/face/faceNames';
import type { CharacterRecipe } from '../../utils/character/recipe';
import { LONGEST_TAKE, MOST_TAKES, takeOfLine, takeOfRecording, takeOfSound, type Take } from '../../utils/character/takes';
import { FaceIcon, PlayIcon, PlusIcon, StopIcon, TrashIcon, VolumeIcon } from '../UI/Icons';
import { Button, IconButton, Segmented, TextInput } from '../UI/kit';
import { SettingRow } from './controls';
import type { TakeWork } from './useTakes';

const chip = (chosen: boolean): string => `h-6 rounded px-2 text-2xs transition-colors duration-75 ${chosen ? 'bg-accent/20 text-accent' : 'bg-well text-ink-2 hover:bg-white/5 hover:text-ink'}`;

const nameOfFile = (file: File): string => file.name.replace(/\.[^.]+$/, '').replaceAll('_', ' ');

/** A recorded voice, as a take. */
const takeOfVoice = async (file: File): Promise<Take> => {
  // Decoding needs no speakers, so this one never plays.
  const sound = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await file.arrayBuffer()).catch(() => { throw new Error(`${file.name} is not a sound that can be opened.`); });
  if (sound.duration > LONGEST_TAKE) throw new Error(`${file.name} is longer than ${LONGEST_TAKE} seconds. Cut it into shorter ones.`);
  return takeOfSound(nameOfFile(file), sound);
};

const TakeRow: React.FC<{ take: Take; work: TakeWork; children: React.ReactNode }> = ({ take, work, children }) => {
  const playing = work.playing?.id === take.id;
  return (
    <div className="flex h-7 items-center gap-1 rounded bg-well pl-0.5 pr-0.5">
      <IconButton label={playing ? 'Stop' : `Play ${take.name}`} active={playing} onClick={() => (playing ? work.stop() : work.play(take))}>{playing ? <StopIcon size={12} /> : <PlayIcon size={12} />}</IconButton>
      <span title={take.name} className="min-w-0 flex-1 truncate text-2xs text-ink-2">{take.name}</span>
      <span className="shrink-0 text-2xs tabular-nums text-ink-3">{take.seconds.toFixed(1)} s</span>
      {children}
    </div>
  );
};

/** Has the character say a line, speak with a recorded voice or play a performance recorded by face tracking, and keeps those wanted with it. */
export const TakeSettings: React.FC<{ recipe: CharacterRecipe; onChange: (recipe: CharacterRecipe) => void; work: TakeWork }> = ({ recipe, onChange, work }) => {
  const [line, setLine] = useState('');
  const [made, setMade] = useState<Take | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const voice = useRef<HTMLInputElement>(null);
  const recording = useRef<HTMLInputElement>(null);
  const kept = made !== null && recipe.takes.some(({ id }) => id === made.id);
  const full = recipe.takes.length >= MOST_TAKES;

  const show = (take: Take) => {
    setProblem(null);
    setMade(take);
    work.play(take);
  };
  const say = () => {
    const take = takeOfLine(line);
    if (take) show(take);
  };
  const open = (event: React.ChangeEvent<HTMLInputElement>, read: (file: File) => Promise<Take>) => {
    const [file] = event.target.files ?? [];
    event.target.value = '';
    if (!file) return;
    read(file).then(show, (error: unknown) => setProblem(error instanceof Error ? error.message : `${file.name} could not be read.`));
  };

  return (
    <>
      <form className="flex gap-1.5" onSubmit={(event) => { event.preventDefault(); say(); }}>
        <TextInput value={line} maxLength={400} placeholder="Type a line for it to say" aria-label="A line for it to say" onChange={(event) => setLine(event.target.value)} className="min-w-0 flex-1" />
        <Button type="submit" size="sm" disabled={!line.trim()}>Say it</Button>
      </form>
      <input ref={voice} type="file" accept="audio/*" className="hidden" onChange={(event) => open(event, async (file) => { const take = await takeOfVoice(file); work.voicedBy(take, file); return take; })} />
      <input ref={recording} type="file" accept=".csv,.tsv,.txt,text/csv" className="hidden" onChange={(event) => open(event, async (file) => takeOfRecording(nameOfFile(file), await file.text()))} />
      <div className="grid grid-cols-2 gap-1.5">
        <Button size="sm" icon={<VolumeIcon size={12} />} title="Its mouth follows a recorded voice" onClick={() => voice.current?.click()}>Speak a recording</Button>
        <Button size="sm" icon={<FaceIcon size={12} />} title="A table (CSV) of the 52 standard face shapes, as face tracking apps save" onClick={() => recording.current?.click()}>Face tracking file</Button>
      </div>
      {problem && <p role="alert" className="text-2xs leading-4 text-bad">{problem}</p>}
      {made && !kept && (
        <TakeRow take={made} work={work}>
          <IconButton label={full ? `No more than ${MOST_TAKES} are kept` : 'Keep it with the character'} disabled={full} onClick={() => onChange({ ...recipe, takes: [...recipe.takes, made] })}><PlusIcon size={12} /></IconButton>
        </TakeRow>
      )}
      {recipe.takes.length > 0 && (
        <div>
          <h4 className="mb-1 text-2xs text-ink-3">Kept with the character</h4>
          <div className="space-y-1">
            {recipe.takes.map((take) => (
              <TakeRow key={take.id} take={take} work={work}>
                <IconButton
                  label={`Remove ${take.name}`}
                  onClick={() => {
                    if (work.playing?.id === take.id) work.stop();
                    onChange({ ...recipe, takes: recipe.takes.filter(({ id }) => id !== take.id) });
                  }}
                >
                  <TrashIcon size={12} />
                </IconButton>
              </TakeRow>
            ))}
          </div>
        </div>
      )}
      <p className="text-2xs leading-4 text-ink-3">What you keep is saved in the model as an animation of that name. In a game, the Face component also moves its mouth with whatever it says there.</p>
    </>
  );
};

type Side = 'Left' | 'both' | 'Right';
const SIDES: readonly { value: Side; label: string }[] = [{ value: 'Right', label: 'Its right' }, { value: 'both', label: 'Both' }, { value: 'Left', label: 'Its left' }];

/** The shapes by what they do: the two of a left and a right are one. */
const MOVES = FACE_SHAPES.filter(({ label }) => !label.endsWith(', right')).map(({ name, label, part }) => {
  const right = FACE_SHAPES.find((other) => other.name === name.replace(/Left$/, 'Right') && other.name !== name && other.label.endsWith(', right'));
  return right ? { part, label: label.replace(/, left$/, ''), Left: name, Right: right.name } : { part, label, Left: name, Right: name };
});

/** The shapes a game, face tracking or an animation moves the face by, to see each. */
export const FaceShapePicker: React.FC<{ shown: readonly string[]; onShow: (names: readonly string[]) => void; amount: number; onAmount: (amount: number) => void }> = ({ shown, onShow, amount, onAmount }) => {
  const [side, setSide] = useState<Side>('both');
  const namesOf = (move: { Left: string; Right: string }, of: Side): string[] => [...new Set(of === 'both' ? [move.Left, move.Right] : [move[of]])];
  const picked = MOVES.find((move) => shown.includes(move.Left) || shown.includes(move.Right));
  const button = (key: string, label: string, names: readonly string[], pressed: boolean) => (
    <button key={key} type="button" aria-pressed={pressed} title={names.join(', ')} onClick={() => onShow(pressed ? [] : names)} className={chip(pressed)}>{label}</button>
  );
  return (
    <>
      <p className="text-2xs leading-4 text-ink-3">The 52 standard shapes and the sounds of speech, saved with the character under their usual names. Pick one to see it.</p>
      <Segmented
        label="Side of the face"
        value={side}
        options={SIDES}
        onChange={(next) => {
          setSide(next);
          if (picked) onShow(namesOf(picked, next));
        }}
      />
      <SettingRow label="How far" value={amount} min={0} max={1} shown={`${Math.round(amount * 100)}%`} changed={false} disabled={!shown.length} onChange={onAmount} onReset={() => undefined} />
      {FACE_PARTS.map(({ id, label }) => (
        <div key={id}>
          <h4 className="mb-1 text-2xs text-ink-3">{label}</h4>
          <div className="flex flex-wrap gap-1">{MOVES.filter(({ part }) => part === id).map((move) => button(move.Left, move.label, namesOf(move, side), picked === move))}</div>
        </div>
      ))}
      <div>
        <h4 className="mb-1 text-2xs text-ink-3">Sounds of speech</h4>
        <div className="flex flex-wrap gap-1">{SPEECH_SHAPES.map(({ name, label }) => button(name, label, [name], shown.includes(name)))}</div>
      </div>
    </>
  );
};
