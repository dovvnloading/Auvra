import React, { useRef, useState } from 'react';
import { EXPRESSIONS, type Expression } from '../../utils/character/expressions';
import { stagePicture } from '../../utils/character/loadKit';
import { MOVEMENTS, type Movement } from '../../utils/character/movements';
import { POSES, type Pose } from '../../utils/character/pose';
import { ChevronDownIcon, EyeIcon, FaceIcon, PersonIcon } from '../UI/Icons';
import { IconButton, Popover, Segmented } from '../UI/kit';
import { ItemPicker } from './controls';
import { MOUTH_POSES, type MouthPose } from './mouthPoses';

/** A button naming what the character does or how it looks, that opens pictures of all it can do, under a heading each where there are several kinds. */
const PictureMenu = <T extends Pose | Movement | Expression>({ label, icon, groups, value, onChange, set, columns }: {
  label: string; icon: React.ReactNode; groups: readonly { heading?: string; choices: readonly T[] }[]; value: T; onChange: (value: T) => void; set: 'poses' | 'faces'; columns: 4 | 5;
}) => {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-label={`${label}: ${value.label}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={label}
        onClick={() => setOpen(!open)}
        className={`flex h-6 items-center gap-1.5 rounded px-1.5 text-2xs transition-colors duration-75 ${open ? 'bg-white/10 text-ink' : 'text-ink-2 hover:bg-white/5 hover:text-ink'}`}
      >
        {icon}
        <span className="whitespace-nowrap">{value.label}</span>
        <ChevronDownIcon size={10} className="shrink-0 text-ink-3" />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} placement="top-start" width={columns * 82} label={label}>
        <div className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto p-2">
          {groups.map(({ heading, choices }) => (
            <div key={heading ?? label}>
              {heading && <h3 className="px-1 pb-1 text-2xs text-ink-3">{heading}</h3>}
              <ItemPicker
                label={heading ?? label}
                choices={choices.map((choice) => ({ id: choice.id, label: choice.label, picture: stagePicture(set, choice.id) }))}
                value={value.id}
                onChange={(id) => { onChange(choices.find((choice) => choice.id === id)!); }}
                captions
                columns={columns}
              />
            </div>
          ))}
        </div>
      </Popover>
    </>
  );
};

const HELD = { heading: 'Holding still', choices: POSES };
const KEPT = { heading: 'Moving', choices: MOVEMENTS };

/** What the character on the stage does, how its face looks, and whether it is lively: ways of looking at it, none of which change it. */
export const RoleBar: React.FC<{
  doing: Pose | Movement;
  onDoing: (doing: Pose | Movement) => void;
  /** Whether it can be moving now, or has to hold still for what is being done to it. */
  canMove: boolean;
  expression: Expression;
  onExpression: (expression: Expression) => void;
  /** How the mouth is held to show the teeth, in place of an expression, or null. */
  mouth: MouthPose | null;
  onMouth: (mouth: MouthPose) => void;
  lively: boolean;
  onLively: () => void;
}> = ({ doing, onDoing, canMove, expression, onExpression, mouth, onMouth, lively, onLively }) => (
  <div role="toolbar" aria-label="Pose and expression" className="absolute bottom-2 left-2 flex items-center gap-0.5 rounded bg-ground/80 p-0.5">
    <PictureMenu<Pose | Movement> label={canMove ? 'Pose or movement to see it in' : 'Pose to see it in'} icon={<PersonIcon size={13} className="shrink-0" />} groups={canMove ? [KEPT, HELD] : [{ choices: POSES }]} value={doing} onChange={onDoing} set="poses" columns={5} />
    {mouth
      ? <Segmented label="Mouth to see the teeth in" value={mouth} onChange={onMouth} options={MOUTH_POSES} className="!bg-transparent" />
      : <PictureMenu label="Expression to see it with" icon={<FaceIcon size={13} className="shrink-0" />} groups={[{ choices: EXPRESSIONS }]} value={expression} onChange={onExpression} set="faces" columns={4} />}
    <span className="mx-0.5 h-4 w-px bg-line" />
    <IconButton label="Blinks and looks at you" shortcut="L" active={lively} onClick={onLively}><EyeIcon size={14} /></IconButton>
  </div>
);
