import type { TailorReply, TailorRequest } from '../../../workers/tailor.worker';
import type { CharacterKit } from '../kit';
import type { CharacterRecipe } from '../recipe';
import { TAILORED_SLOTS, type TailoredSlot } from './garments';
import type { TailorsKit } from './layers';
import { openShop, type TailorOrder, type TailorsWork } from './shop';
import { isLow, isTied, wearsTailored } from './wardrobe';

/** Clothes are made beside the page, so that it never stops while they are. */

/** The tailor is sent home after so long without work, in milliseconds. */
const IDLE = 90_000;
const WORKS_KEPT = 6;

/** What is asked of the clothes alone, whatever body wears them: colours are no part of it. */
export const clothesKey = ({ clothes, outfit, shoes }: CharacterRecipe): string => JSON.stringify([
  ...TAILORED_SLOTS.map((slot) => clothes[slot] && [clothes[slot].garment, clothes[slot].shape, clothes[slot].look.fabric]), clothes.tucked, outfit, shoes,
]);

/** What is asked of a tailor, as one word. */
export const orderKey = (recipe: CharacterRecipe): string => `${clothesKey(recipe)} ${JSON.stringify([recipe.macros, ...[recipe.details, recipe.uneven].map((values) => Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1))), recipe.sculpt])}`;

/** What goes on after what: a glove goes under a sleeve, and a jacket over nearly all. */
const putOnOrder = ({ top, waist, neck, tucked }: CharacterRecipe['clothes']): readonly TailoredSlot[] => {
  // A dress is not tucked into anything.
  const inside = tucked && top?.garment !== 'dress';
  const low = isLow({ waist, top });
  return ['hands', ...(inside ? (['top', 'bottom', 'waist'] as const) : low ? (['bottom', 'waist', 'top'] as const) : (['bottom', 'top', 'waist'] as const)), ...(isTied({ neck }) ? (['neck', 'over'] as const) : (['over', 'neck'] as const))];
};

const orderOf = (kit: CharacterKit, { clothes, outfit, shoes }: CharacterRecipe, positions: Float32Array): TailorOrder => {
  return {
    positions: positions.slice(),
    pieces: putOnOrder(clothes).flatMap((slot) => {
      const piece = clothes[slot];
      return piece ? [{ slot, garment: piece.garment, shape: piece.shape, fabric: piece.look.fabric }] : [];
    }),
    under: [shoes, outfit].flatMap((id) => {
      const item = id ? kit.item(id) : undefined;
      return item ? [item] : [];
    }),
  };
};

class TailorRoom {
  private readonly kit: CharacterKit;
  private worker: Worker | null = null;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private next = 0;
  private readonly waiting = new Map<number, { done: (work: TailorsWork) => void; failed: (error: Error) => void }>();
  private readonly works = new Map<string, Promise<TailorsWork>>();

  constructor(kit: CharacterKit) {
    this.kit = kit;
  }

  make(recipe: CharacterRecipe, positions: Float32Array): Promise<TailorsWork> {
    const key = orderKey(recipe);
    const work = this.works.get(key) ?? this.send(orderOf(this.kit, recipe, positions));
    this.works.delete(key);
    this.works.set(key, work);
    if (this.works.size > WORKS_KEPT) this.works.delete(this.works.keys().next().value!);
    // What went wrong once is tried again when it is next asked for.
    work.catch(() => { if (this.works.get(key) === work) this.works.delete(key); });
    return work;
  }

  private async send(order: TailorOrder): Promise<TailorsWork> {
    if (typeof Worker === 'undefined') return openShop(this.kit)(order);
    const worker = this.worker ?? this.open();
    clearTimeout(this.idle);
    this.next += 1;
    const id = this.next;
    try {
      return await new Promise<TailorsWork>((done, failed) => {
        this.waiting.set(id, { done, failed });
        worker.postMessage({ type: 'order', id, order } satisfies TailorRequest);
      });
    } finally {
      this.waiting.delete(id);
      if (!this.waiting.size) this.idle = setTimeout(() => this.close(), IDLE);
    }
  }

  private open(): Worker {
    const worker = new Worker(new URL('../../../workers/tailor.worker.ts', import.meta.url), { type: 'module' });
    this.worker = worker;
    worker.onmessage = ({ data }: MessageEvent<TailorReply>) => {
      const asked = this.waiting.get(data.id);
      if ('work' in data) asked?.done(data.work);
      else asked?.failed(new Error(data.error));
    };
    worker.onerror = ({ message }) => {
      for (const { failed } of this.waiting.values()) failed(new Error(message || 'The clothes could not be made.'));
      this.close();
    };
    const { body, bodyVertexCount, basePositions, bones, weightBones, weightValues } = this.kit;
    const kit: TailorsKit = { body, bodyVertexCount, basePositions, bones, weightBones, weightValues };
    worker.postMessage({ type: 'kit', kit } satisfies TailorRequest);
    return worker;
  }

  private close(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}

const rooms = new WeakMap<CharacterKit, TailorRoom>();

/** Makes what a character wears made to measure, on a body whose kit vertices are at `positions`; null where nothing it wears is. */
export const tailoredFor = async (kit: CharacterKit, recipe: CharacterRecipe, positions: Float32Array): Promise<TailorsWork | null> => {
  if (!wearsTailored(recipe.clothes)) return null;
  const room = rooms.get(kit) ?? new TailorRoom(kit);
  rooms.set(kit, room);
  return room.make(recipe, positions);
};
