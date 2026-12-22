import React, { useRef, useState } from 'react';
import { EXPRESSIONS, type Expression } from '../../utils/character/expressions';
import { stagePicture } from '../../utils/character/loadKit';
import { POSES, type Pose } from '../../utils/character/pose';
import { ChevronDownIcon, EyeIcon, FaceIcon, PersonIcon } from '../UI/Icons';
import { IconButton, Popover, Segmented } from '../UI/kit';
import { ItemPicker } from './controls';
import { MOUTH_POSES, type MouthPose } from './mouthPoses';

/** A button naming the pose or expression shown, that opens pictures of all of them. */
const PictureMenu = <T extends Pose | Expression>({ label, icon, choices, value, onChange, set }: {
  label: string; icon: React.ReactNode; choices: readonly T[]; value: T; onChange: (value: T) => void; set: 'poses' | 'faces';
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
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} placement="top-start" width={328} label={label}>
        <div className="p-2">
          <ItemPicker
            label={label}
            choices={choices.map((choice) => ({ id: choice.id, label: choice.label, picture: stagePicture(set, choice.id) }))}
            value={value.id}
            onChange={(id) => { onChange(choices.find((choice) => choice.id === id)!); }}
            captions
            columns={4}
          />
        </div>
      </Popover>
    </>
  );
};

/** How the character on the stage is posed, what its face does, and whether it is lively: ways of looking at it, none of which change it. */
export const RoleBar: React.FC<{
  pose: Pose;
  onPose: (pose: Pose) => void;
  expression: Expression;
  onExpression: (expression: Expression) => void;
  /** How the mouth is held to show the teeth, in place of an expression, or null. */
  mouth: MouthPose | null;
  onMouth: (mouth: MouthPose) => void;
  lively: boolean;
  onLively: () => void;
}> = ({ pose, onPose, expression, onExpression, mouth, onMouth, lively, onLively }) => (
  <div role="toolbar" aria-label="Pose and expression" className="absolute bottom-2 left-2 flex items-center gap-0.5 rounded bg-ground/80 p-0.5">
    <PictureMenu label="Pose to see it in" icon={<PersonIcon size={13} className="shrink-0" />} choices={POSES} value={pose} onChange={onPose} set="poses" />
    {mouth
      ? <Segmented label="Mouth to see the teeth in" value={mouth} onChange={onMouth} options={MOUTH_POSES} className="!bg-transparent" />
      : <PictureMenu label="Expression to see it with" icon={<FaceIcon size={13} className="shrink-0" />} choices={EXPRESSIONS} value={expression} onChange={onExpression} set="faces" />}
    <span className="mx-0.5 h-4 w-px bg-line" />
    <IconButton label="Blinks and looks at you" shortcut="L" active={lively} onClick={onLively}><EyeIcon size={14} /></IconButton>
  </div>
);
