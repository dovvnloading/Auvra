import type { TailorReply, TailorRequest } from '../../../workers/tailor.worker';
import type { CharacterKit } from '../kit';
import type { CharacterRecipe } from '../recipe';
import type { TailorsKit } from './layers';
import { openShop, type TailorOrder, type TailorsWork } from './shop';
import { wearsTailored } from './wardrobe';

/** Clothes are made beside the page, so that it never stops while they are. */

/** The tailor is sent home after so long without work, in milliseconds. */
const IDLE = 90_000;
const WORKS_KEPT = 6;

/** What is asked of the clothes alone, whatever body wears them: colours are no part of it. */
export const clothesKey = ({ clothes, outfit, shoes }: CharacterRecipe): string => JSON.stringify([
  ...[clothes.top, clothes.bottom, clothes.over].map((piece) => piece && [piece.garment, piece.shape, piece.look.fabric]), clothes.tucked, outfit, shoes,
]);

/** What is asked of a tailor, as one word. */
export const orderKey = (recipe: CharacterRecipe): string => `${clothesKey(recipe)} ${JSON.stringify([recipe.macros, Object.entries(recipe.details).sort(([a], [b]) => (a < b ? -1 : 1))])}`;

const orderOf = (kit: CharacterKit, { clothes, outfit, shoes }: CharacterRecipe, positions: Float32Array): TailorOrder => {
  // A dress is not tucked into anything.
  const inside = clothes.tucked && clothes.top?.garment !== 'dress';
  return {
    positions: positions.slice(),
    pieces: (inside ? (['top', 'bottom', 'over'] as const) : (['bottom', 'top', 'over'] as const)).flatMap((slot) => {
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
