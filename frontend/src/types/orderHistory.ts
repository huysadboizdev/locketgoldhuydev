import type {ActivationOrder} from './api';
import type {KeyProductType, NetflixOrder} from './netflix';

export type OrderHistoryFilter = 'all' | KeyProductType;
export type OrderHistoryEntry =
  | {source: 'activation'; service: 'locket'; order: ActivationOrder}
  | {source: 'key'; service: KeyProductType; order: NetflixOrder};
export interface OrderHistoryResponse {
  success: boolean;
  items: OrderHistoryEntry[];
  pagination: {total: number; limit: number; offset: number; has_more: boolean};
}
