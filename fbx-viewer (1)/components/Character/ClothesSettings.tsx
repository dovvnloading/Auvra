import React, { useRef, useState } from 'react';
import { ColourField } from '../UI/ColourPicker';
import { ChevronDownIcon, ResetIcon } from '../UI/Icons';
import { IconButton, Popover, Section, Segmented } from '../UI/kit';
import { GARMENTS } from '../../utils/character/clothLook';
import type { CharacterKit, KitItemSlot } from '../../utils/character/kit';
import { clothesPicture } from '../../utils/character/loadKit';
import { dressedIn, wearing, type CharacterRecipe } from '../../utils/character/recipe';
import { FABRICS, fabricNamed, type FabricId } from '../../utils/character/tailor/fabrics';
import { TAILORED, tailoredNamed, type ShapeKey, type TailoredSlot } from '../../utils/character/tailor/garments';
import type { TailoredLook } from '../../utils/character/tailor/tailored';
import { freshPiece, type TailoredPiece } from '../../utils/character/tailor/wardrobe';
import { ItemPicker, SettingGroup, SettingRow, type PickerChoice } from './controls';
import { ClothRow, PatternPicker } from './ClothSettings';

/** What a character wears: a place at a time, and how what is worn there is cut, coloured and worn. */

type Place = TailoredSlot | 'shoes' | 'hat' | 'outfit';
const PLACES: readonly { value: Place; label: string; hint: string }[] = [
  { value: 'top', label: 'Top', hint: 'Shirts, jumpers and dresses, made to fit' },
  { value: 'bottom', label: 'Bottom', hint: 'Trousers, shorts and skirts, made to fit' },
  { value: 'over', label: 'Jacket', hint: 'Jackets, coats and cardigans, worn over the rest' },
  { value: 'shoes', label: 'Shoes', hint: 'Shoes and socks' },
  { value: 'hat', label: 'Hat', hint: 'Hats' },
  { value: 'outfit', label: 'Outfit', hint: 'Whole outfits, worn as one' },
];
const isSewn = (place: Place): place is TailoredSlot => place === 'top' || place === 'bottom' || place === 'over';

/** Words for a cut by where it stands, from one end to the other. */
type FiveWords = readonly [string, string, string, string, string];
const wordFor = (value: number, words: FiveWords): string => words[Math.min(4, Math.floor(value * 5))];
const CUTS: Readonly<Record<ShapeKey, { label: string; hint: string; words: FiveWords }>> = {
  fit: { label: 'Fit', hint: 'How much room there is in it', words: ['Close', 'Slim', 'Regular', 'Loose', 'Oversized'] },
  length: { label: 'Length', hint: 'How far down it goes', words: ['Very short', 'Short', 'Medium', 'Long', 'Full'] },
  sleeves: { label: 'Sleeves', hint: 'How far down the arms its sleeves go', words: ['Short', 'To the elbow', 'Below the elbow', 'Three-quarter', 'Long'] },
  neck: { label: 'Neckline', hint: 'How far down the neckline goes', words: ['High', 'Small', 'Medium', 'Low', 'Deep'] },
  flare: { label: 'Width at the hem', hint: 'From tapered to flared', words: ['Tapered', 'Straight', 'Wide', 'Very wide', 'Flared'] },
  open: { label: 'Front', hint: 'How far it stands open', words: ['Closed', 'Ajar', 'Open', 'Wide open', 'Thrown open'] },
};
const cutWords = (key: ShapeKey, value: number): string => (key === 'open' && value > 0 && value < 0.2 ? 'Ajar' : wordFor(value, CUTS[key].words));

const WEAR: readonly { key: 'creased' | 'washed' | 'worn' | 'dirt'; label: string; hint: string }[] = [
  { key: 'creased', label: 'Creases', hint: 'From pressed to slept in' },
  { key: 'washed', label: 'Faded', hint: 'As cloth is after many washes: paler where it rubs' },
  { key: 'worn', label: 'Worn through', hint: 'Frayed edges, bare threads and thin places' },
  { key: 'dirt', label: 'Dirt', hint: 'Mud and grime, most of it low down' },
];
const percent = (value: number): string => (value ? `${Math.round(value * 100)}%` : 'None');

let keptPlace: Place = 'top';
let wearOpen = false;

const FabricPicker: React.FC<{ value: FabricId; onChange: (fabric: FabricId) => void }> = ({ value, onChange }) => {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { label } = fabricNamed(value);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-label="Fabric"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`Fabric: ${label}`}
        onClick={() => setOpen(!open)}
        className={`flex h-6 w-36 shrink-0 items-center gap-1.5 rounded border bg-well pl-1 pr-1.5 text-2xs text-ink-2 transition-colors duration-75 hover:text-ink ${open ? 'border-accent' : 'border-line hover:border-gray-600'}`}
      >
        <img src={clothesPicture(`fabric-${value}`) ?? undefined} alt="" draggable={false} className="h-4 w-4 shrink-0 rounded-sm object-cover" />
        <span className="min-w-0 flex-1 truncate text-left">{label}</span>
        <ChevronDownIcon size={10} className="shrink-0 text-ink-3" />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} width={272} label="Fabric">
        <div className="p-2">
          <ItemPicker
            label="Fabrics"
            columns={4}
            captions
            choices={FABRICS.map((fabric) => ({ id: fabric.id, label: fabric.label, picture: clothesPicture(`fabric-${fabric.id}`) }))}
            value={value}
            onChange={(id) => onChange(id as FabricId)}
          />
        </div>
      </Popover>
    </>
  );
};

/** How a garment made to measure is cut, what of, and how it has been worn. */
const PieceSettings: React.FC<{ piece: TailoredPiece; onChange: (piece: TailoredPiece) => void; children?: React.ReactNode }> = ({ piece, onChange, children }) => {
  const [open, setOpen] = useState(wearOpen);
  const { label, sliders } = tailoredNamed(piece.garment)!;
  const fresh = freshPiece(piece.garment);
  const { shape, look } = piece;
  const cut = (key: ShapeKey, value: number) => onChange({ ...piece, shape: { ...shape, [key]: value } });
  const made = (change: Partial<TailoredLook>) => onChange({ ...piece, look: { ...look, ...change } });
  /** Stitching in the colour of the cloth stays in it. */
  const recolour = (picked: string) => {
    const colour = picked.toLowerCase();
    made(look.thread === look.colour ? { colour, thread: colour } : { colour });
  };
  const changedCuts = sliders.filter((key) => shape[key] !== fresh.shape[key]);
  const changedWear = WEAR.filter(({ key }) => look[key] !== fresh.look[key]);
  const redone = (['fabric', 'colour', 'pattern', 'thread'] as const).filter((key) => look[key] !== fresh.look[key]);
  return (
    <>
      <Section title={label} actions={redone.length + changedCuts.length + changedWear.length > 0 && <IconButton label={`The ${label.toLowerCase()} as it came`} onClick={() => onChange(fresh)}><ResetIcon size={12} /></IconButton>}>
        <div className="space-y-1">
          <div className="flex h-7 items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-2xs text-ink-2">Fabric</span>
            <FabricPicker value={look.fabric} onChange={(fabric) => made({ fabric })} />
          </div>
          <div className="flex h-7 items-center gap-2">
            <ColourField value={look.colour} onChange={recolour} label={`${label} colour`} />
            <span className="min-w-0 flex-1 truncate text-2xs text-ink-2">Colour</span>
            <PatternPicker label={label} look={look} ground={look.colour} onChange={({ pattern, second, size }) => made({ pattern, second, size })} />
          </div>
          <div className="flex h-7 items-center gap-2">
            <ColourField value={look.thread} onChange={(thread) => made({ thread: thread.toLowerCase() })} label={`${label} stitching`} />
            <span className="min-w-0 flex-1 truncate text-2xs text-ink-2">Stitching</span>
          </div>
        </div>
        <div className="mt-2 space-y-2">
          {sliders.map((key) => (
            <SettingRow
              key={key}
              label={CUTS[key].label}
              hint={CUTS[key].hint}
              value={shape[key]}
              min={0}
              max={1}
              shown={cutWords(key, shape[key])}
              changed={shape[key] !== fresh.shape[key]}
              onChange={(value) => cut(key, value)}
              onReset={() => cut(key, fresh.shape[key])}
            />
          ))}
        </div>
        {children}
      </Section>
      <SettingGroup
        label="Wear and dirt"
        open={open}
        onToggle={() => {
          wearOpen = !open;
          setOpen(!open);
        }}
        changed={changedWear.length}
        onReset={() => made({ creased: fresh.look.creased, washed: fresh.look.washed, worn: fresh.look.worn, dirt: fresh.look.dirt })}
      >
        {WEAR.map(({ key, label: name, hint }) => (
          <SettingRow key={key} label={name} hint={hint} value={look[key]} min={0} max={1} shown={percent(look[key])} changed={look[key] !== fresh.look[key]} onChange={(value) => made({ [key]: value })} onReset={() => made({ [key]: fresh.look[key] })} />
        ))}
        {look.dirt > 0 && (
          <div className="flex h-7 items-center gap-2">
            <ColourField value={look.dirtColour} onChange={(dirtColour) => made({ dirtColour: dirtColour.toLowerCase() })} label={`Dirt on the ${label.toLowerCase()}`} />
            <span className="text-2xs text-ink-2">Dirt colour</span>
          </div>
        )}
      </SettingGroup>
    </>
  );
};

/** The colours of what of the kit's own is worn in a place, a row for each part of it. */
const KitColours: React.FC<{ id: string; recipe: CharacterRecipe; onChange: (recipe: CharacterRecipe) => void }> = ({ id, recipe, onChange }) => (
  <Section title="Colours">
    <div className="space-y-1">
      {(GARMENTS[id]?.parts ?? []).map((part) => (
        <ClothRow
          key={part.part}
          of={part}
          look={recipe.cloth[part.part]}
          onChange={(look) => {
            const cloth = { ...recipe.cloth };
            if (look) cloth[part.part] = look;
            else delete cloth[part.part];
            onChange({ ...recipe, cloth });
          }}
        />
      ))}
    </div>
  </Section>
);

export const ClothesSettings: React.FC<{ kit: CharacterKit; recipe: CharacterRecipe; onChange: (recipe: CharacterRecipe) => void }> = ({ kit, recipe, onChange }) => {
  const [place, setPlace] = useState<Place>(() => (keptPlace === 'top' && recipe.outfit ? 'outfit' : keptPlace));
  const { clothes, outfit } = recipe;
  const kitChoices = (slot: KitItemSlot, fits?: 'female' | 'male'): PickerChoice[] => kit.items
    .filter((item) => item.kind === 'clothes' && item.slot === slot && (!fits || item.fits === fits))
    .map((item) => ({ id: item.id, label: item.label, picture: item.thumbUrl }));
  const none: PickerChoice = { id: null, label: 'None', picture: null };
  const piece = isSewn(place) ? clothes[place] : null;
  const set = (change: Partial<typeof clothes>) => onChange({ ...recipe, clothes: { ...clothes, ...change } });
  const whole = outfit ? kit.item(outfit)?.label : undefined;
  return (
    <>
      <Section>
        <Segmented
          label="What to dress"
          value={place}
          onChange={(next) => {
            keptPlace = next;
            setPlace(next);
          }}
          options={PLACES}
          className="mb-2 !flex [&>button]:flex-1"
        />
        {isSewn(place) && (
          <>
            <ItemPicker
              label={PLACES.find(({ value }) => value === place)!.label}
              choices={[none, ...TAILORED.filter(({ slot }) => slot === place).map(({ id, label }) => ({ id, label, picture: clothesPicture(id) }))]}
              // Under a whole outfit there is nothing to call none.
              value={piece ? piece.garment : whole && place !== 'over' ? '' : null}
              onChange={(id) => onChange(dressedIn(recipe, place, id))}
              captions
            />
            {whole && place !== 'over' && <p className="mt-2 text-2xs leading-4 text-ink-3">They wear a whole outfit now: {whole}. Pick something here and the rest of it stays on as separate clothes.</p>}
          </>
        )}
        {(place === 'shoes' || place === 'hat') && (
          <ItemPicker label={place === 'shoes' ? 'Shoes' : 'Hat'} choices={[none, ...kitChoices(place)]} value={recipe[place]} onChange={(id) => onChange(wearing(recipe, place, id))} captions />
        )}
        {place === 'outfit' && (
          <>
            <ItemPicker label="Outfit" choices={[none]} value={outfit} onChange={(id) => onChange(wearing(recipe, 'outfit', id))} captions />
            {([['female', 'Women’s cut'], ['male', 'Men’s cut']] as const).map(([fits, title]) => (
              <React.Fragment key={fits}>
                <h4 className="mb-1 mt-2 text-2xs text-ink-3">{title}</h4>
                <ItemPicker label={`${title} outfits`} choices={kitChoices('outfit', fits)} value={outfit} onChange={(id) => onChange(wearing(recipe, 'outfit', id))} captions />
              </React.Fragment>
            ))}
            <p className="mt-2 text-2xs leading-4 text-ink-3">Any outfit fits any body. It takes the place of a separate top and bottom.</p>
          </>
        )}
      </Section>
      {piece && isSewn(place) && (
        <PieceSettings key={piece.garment} piece={piece} onChange={(next) => set({ [place]: next })}>
          {place === 'top' && clothes.bottom && piece.garment !== 'dress' && (
            <label className="mt-2 flex h-6 items-center gap-1.5 text-2xs text-ink-2" title={`Worn inside the ${tailoredNamed(clothes.bottom.garment)!.label.toLowerCase()}`}>
              <input type="checkbox" checked={clothes.tucked} onChange={(event) => set({ tucked: event.target.checked })} />
              Tucked in
            </label>
          )}
        </PieceSettings>
      )}
      {!isSewn(place) && recipe[place] && <KitColours id={recipe[place]} recipe={recipe} onChange={onChange} />}
    </>
  );
};
