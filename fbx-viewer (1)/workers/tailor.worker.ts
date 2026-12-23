import { openShop, type TailorOrder, type TailorsWork } from '../utils/character/tailor/shop';
import type { TailorsKit } from '../utils/character/tailor/layers';
import { isDedicatedWorkerMessage } from './dedicatedWorkerMessage';

export type TailorRequest = { type: 'kit'; kit: TailorsKit } | { type: 'order'; id: number; order: TailorOrder };
export type TailorReply = { id: number; work: TailorsWork } | { id: number; error: string };

const scope = self as unknown as { onmessage: ((event: MessageEvent<TailorRequest>) => void) | null; postMessage: (reply: TailorReply) => void };

let shop: ReturnType<typeof openShop> | null = null;

scope.onmessage = (event) => {
  if (!isDedicatedWorkerMessage(event)) return;
  const { data } = event;
  if (data.type === 'kit') {
    shop = openShop(data.kit);
    return;
  }
  try {
    if (!shop) throw new Error('There is no one to make clothes for.');
    scope.postMessage({ id: data.id, work: shop(data.order) });
  } catch (error) {
    scope.postMessage({ id: data.id, error: error instanceof Error ? error.message : 'The clothes could not be made.' });
  }
};
