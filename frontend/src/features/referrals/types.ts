export interface Pagination {total: number; limit: number; offset: number; has_more: boolean}
export interface Page<T> {success: boolean; items: T[]; pagination: Pagination}
export interface RewardPlan {id: number; name: string}
export const REDEMPTION_MONTHS = [1, 3, 6, 12] as const;
export type RedemptionMonths = typeof REDEMPTION_MONTHS[number];
export interface RewardCatalogProduct {plan_code: string; name: string; months: RedemptionMonths; duration_days: number | null; stock: number; available: boolean}
export const formatRewardStock = (product: Pick<RewardCatalogProduct, 'stock' | 'available'>) => `Còn ${product.stock}${product.stock === 0 ? ' · Hết hàng' : !product.available ? ' · Tạm ngưng' : ''}`;
export interface ReferralSummary {
  code: string; link_path: string; enabled: boolean; redemption_enabled: boolean;
  threshold: number; reward_months: number; reward_plan: RewardPlan | null;
  progress: number; registered_count: number; qualified_count: number; completed_cycles: number;
  pending_months: number; unlocked_months: number; reserved_months: number; used_months: number;
  available_months: number; debt_months: number; can_redeem: boolean; blocked_reason: string | null;
  recipient?: string | null;
  reward_source?: 'locket_gold' | 'legacy_plan';
  reward_products?: RewardCatalogProduct[];
  points?: number; reserved_points?: number; used_points?: number; debt_points?: number;
}
export interface Invitee {id: number; display_name: string; status: string; created_at: number; qualified_at?: number | null}
export interface LedgerEntry {id: number; kind: string; months: number; points?: number; unit?: 'points' | 'months'; created_at: number; note?: string; cycle_id?: number | null}
export interface Redemption {
  id: number; recipient: string; plan_name: string; months: number; status: string;
  created_at: number; completed_at?: number | null; note?: string | null;
  user_id?: number; username?: string;
  reward_source?: 'locket_gold' | 'legacy_plan'; product_plan_code?: string | null; key_order_id?: number | null;
  points_spent?: number;
}
export interface ReferralConfig {enabled: boolean; redemption_enabled: boolean; reward_plan_id: number | null; threshold: number; reward_months: number; started_at?: number | null; reward_source?: 'locket_gold' | 'legacy_plan'}
export interface ReferralUser {id: number; username: string; registered_count: number; qualified_count: number; progress: number; completed_cycles: number; available_months: number; used_months: number; debt_months: number; points?: number; reserved_points?: number; used_points?: number; debt_points?: number}
export type RedemptionAction = 'start' | 'complete' | 'reject' | 'review' | 'release';
export const statusLabel: Record<string, string> = {
  pending: 'Chờ xử lý', processing: 'Đang giao', review: 'Chờ đối soát', completed: 'Đã giao',
  rejected: 'Đã từ chối', released: 'Đã trả quyền đổi thưởng', failed: 'Thất bại', registered: 'Đã đăng ký',
  qualified: 'Đã mua hợp lệ', reversed: 'Đã thu hồi', revoked: 'Đã thu hồi', void: 'Đã thu hồi',
};
export const ledgerLabel: Record<string, string> = {
  point_earned: 'Cộng điểm giới thiệu', point_reversed: 'Thu hồi điểm giới thiệu',
  point_reserved: 'Giữ quyền nhận quà', point_released: 'Trả quyền nhận quà', point_spent: 'Đã dùng điểm nhận quà',
  earn: 'Tích lũy', earned: 'Tích lũy', qualify: 'Người mua hợp lệ', unlock: 'Chốt vòng thưởng',
  cycle: 'Chốt vòng thưởng', reserve: 'Giữ chỗ đổi thưởng', release: 'Trả tháng giữ chỗ',
  consume: 'Đã dùng', used: 'Đã dùng', reverse: 'Thu hồi thưởng', reversal: 'Thu hồi thưởng', adjustment: 'Điều chỉnh',
  pending: 'Tháng tích lũy chờ đủ vòng', pending_void: 'Thu hồi tháng đang tích lũy',
  cycle_release: 'Chốt vòng và mở tháng thưởng', release_hold: 'Trả tháng giữ chỗ', redeemed: 'Hoàn tất dùng tháng đã giữ chỗ',
};
export const blockedReason: Record<string, string> = {
  redemption_disabled: 'Chức năng đổi thưởng đang tạm ngưng.',
  invalid_reward_plan: 'Gói thưởng hiện chưa sẵn sàng. Vui lòng chờ admin cập nhật.',
  redemption_in_progress: 'Bạn đang có một yêu cầu đổi thưởng chờ xử lý. Hãy theo dõi trong lịch sử.',
  insufficient_months: 'Chưa có tháng đã chốt để sử dụng. Hãy tích lũy đủ 12 người mua hợp lệ cho một vòng.',
  insufficient_points: 'Cần ít nhất 12 điểm từ 12 người mua hợp lệ để chọn một phần quà Locket Gold.',
  catalog_unavailable: 'Danh mục Locket Gold chưa có gói thưởng khả dụng. Vui lòng thử lại sau.',
  service_disabled: 'Nguồn giao key Locket Gold hiện chưa sẵn sàng. Vui lòng thử lại sau.',
  product_unavailable: 'Gói Locket Gold đã hết hàng hoặc đang tạm ngưng.',
  invalid_reward_product: 'Gói thưởng không hợp lệ. Hãy chọn đúng sản phẩm trong danh mục Locket Gold.',
  reward_product_unavailable: 'Gói Locket Gold hiện đã hết hàng hoặc nguồn giao key đang tạm ngưng.',
  invalid_reward_source: 'Nguồn phần thưởng chưa hợp lệ. Vui lòng kiểm tra cấu hình referral.',
};
export const formatReferralDate = (value?: number | null) => value ? new Date(value * 1000).toLocaleString('vi-VN', {timeZone: 'Asia/Bangkok'}) : '—';
