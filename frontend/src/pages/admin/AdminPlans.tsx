import { useAdminRefresh } from '../../hooks/useAdminRefresh';
import React, { useState, useEffect, useCallback } from 'react';
import { MANUAL_LOCKET_NAME, MANUAL_LOCKET_PRO_NAME, isManualLocketProvider, manualLocketName, manualLocketWaitMessage, isPlanAvailableForNewSale } from '../../utils/manualLocket';
import {
  Plus,
  Edit2,
  Trash2,
  Check,
  RefreshCw,
  AlertCircle,
  Loader2,
  Flame,
  Layers,
} from 'lucide-react';
import { Modal } from '../../components/admin/Modal';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { AdminPagination, ADMIN_PAGE_SIZE } from '../../components/admin/AdminPagination';
import {
  fetchAdminPlans,
  createAdminPlan,
  updateAdminPlan,
  toggleAdminPlan,
  deleteAdminPlan,
} from '../../api/adminEndpoints';
import type { AdminPlanItem } from '../../types/admin';
import { formatSpotifyDuration } from '../../utils/spotify';

const integerFormatter = new Intl.NumberFormat('vi-VN', {
  maximumFractionDigits: 0,
  useGrouping: true,
});

const formatGroupedInteger = (value: number) =>
  integerFormatter.format(Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0);

const parseGroupedInteger = (value: string) => {
  const digits = value.replace(/\D/g, '');
  if (!digits) return 0;

  const parsed = Number(digits);
  return Number.isSafeInteger(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
};

export const AdminPlans: React.FC = () => {
  const [plans, setPlans] = useState<AdminPlanItem[]>([]);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create / Edit Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<AdminPlanItem | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Form Fields
  const [serviceType, setServiceType] = useState<'locket' | 'spotify'>('locket');
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [durationDays, setDurationDays] = useState<number | ''>('');
  const [durationUnit, setDurationUnit] = useState<'day' | 'month' | 'year'>('day');
  const [priceVnd, setPriceVnd] = useState<number | ''>('');
  const [productId, setProductId] = useState('');
  const [supportedPlatforms, setSupportedPlatforms] = useState<'all' | 'ios' | 'android'>('all');
  const [iosFulfillmentMode, setIosFulfillmentMode] = useState<'auto_activation' | 'manual_contact' | 'disabled'>('auto_activation');
  const [androidFulfillmentMode, setAndroidFulfillmentMode] = useState<'apk_download' | 'manual_contact' | 'disabled'>('apk_download');
  const [activationProvider, setActivationProvider] = useState<'legacy_locket' | 'lunakey' | 'manual_locket' | 'manual_locket_pro'>('legacy_locket');
  const [providerCategory, setProviderCategory] = useState<'1month' | '3month' | '6month' | 'yearly'>('1month');
  const [warrantyMonths, setWarrantyMonths] = useState<number>(0);
  const [warrantyPolicy, setWarrantyPolicy] = useState('');

  const handleLunaKeyCategoryChange = (cat: '1month' | '3month' | '6month' | 'yearly') => {
    setProviderCategory(cat);
    const durations: Record<string, number> = { '1month': 30, '3month': 90, '6month': 180, 'yearly': 365 };
    const warranties: Record<string, number> = { '1month': 1, '3month': 1, '6month': 2, 'yearly': 2 };
    setDurationDays(durations[cat] || 30);
    setWarrantyMonths(warranties[cat] || 1);
    if (!warrantyPolicy) setWarrantyPolicy('shop_calendar_months');
  };
  const [allowExistingGold, setAllowExistingGold] = useState(false);
  const [featuresText, setFeaturesText] = useState('');
  const [isPopular, setIsPopular] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [sortOrder, setSortOrder] = useState<number>(0);
  const priceCoin = Math.floor(Number(priceVnd) / 1000);

  // Delete modal
  const [deletingPlan, setDeletingPlan] = useState<AdminPlanItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleProviderChange = (next: typeof activationProvider) => {
    setActivationProvider(next);
    if (next === 'manual_locket_pro') {
      setServiceType('locket');
      setName(''); setSlug(''); setShortDescription('');
      setDurationDays(''); setPriceVnd(''); setFeaturesText('');
      setWarrantyMonths(0); setWarrantyPolicy(''); setAllowExistingGold(false);
    }
    if (next === 'lunakey') handleLunaKeyCategoryChange(providerCategory);
    if (isManualLocketProvider(next)) {
      setIosFulfillmentMode(supportedPlatforms === 'android' ? 'disabled' : 'manual_contact');
      setAndroidFulfillmentMode(supportedPlatforms === 'ios' ? 'disabled' : 'manual_contact');
    } else if (activationProvider === 'manual_locket_pro') {
      setIosFulfillmentMode(supportedPlatforms === 'android' ? 'disabled' : 'auto_activation');
      setAndroidFulfillmentMode(supportedPlatforms === 'ios' ? 'disabled' : 'apk_download');
    }
  };

  const loadPlans = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const res = await fetchAdminPlans();
      if (res.success) {
        setPlans(res.plans);
      }
    } catch (err: any) {
      setError(err.message || 'Không thể tải danh sách gói dịch vụ.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useAdminRefresh(loadPlans);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const pages = Math.max(1, Math.ceil(plans.length / ADMIN_PAGE_SIZE));
  const visiblePlans = plans.slice((page - 1) * ADMIN_PAGE_SIZE, page * ADMIN_PAGE_SIZE);

  useEffect(() => {
    setPage((current) => Math.min(current, pages));
  }, [pages]);

  const handleOpenCreate = () => {
    setServiceType('locket');
    setEditingPlan(null);
    setName('');
    setSlug('');
    setShortDescription('');
    setDurationDays('');
    setDurationUnit('day');
    setPriceVnd('');
    setProductId('');
    setSupportedPlatforms('all');
    setIosFulfillmentMode('auto_activation');
    setAndroidFulfillmentMode('apk_download');
    setActivationProvider('legacy_locket');
    setProviderCategory('1month');
    setWarrantyMonths(0);
    setWarrantyPolicy('');
    setAllowExistingGold(false);
    setFeaturesText('');
    setIsPopular(false);
    setIsActive(true);
    setSortOrder(0);
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (plan: AdminPlanItem) => {
    setServiceType(plan.service_type || 'locket');
    setEditingPlan(plan);
    setName(plan.name);
    setSlug(plan.slug);
    setShortDescription(plan.short_description || '');
    setDurationDays(plan.service_type === 'spotify' ? plan.duration_value || plan.duration_days : plan.duration_days);
    setDurationUnit(plan.duration_unit || 'day');
    setPriceVnd(plan.price_vnd);
    setProductId(plan.product_id || '');
    setSupportedPlatforms(plan.supported_platforms);
    setIosFulfillmentMode(plan.ios_fulfillment_mode || (plan.supported_platforms === 'android' ? 'disabled' : 'auto_activation'));
    setAndroidFulfillmentMode(plan.android_fulfillment_mode || (plan.supported_platforms === 'ios' ? 'disabled' : 'apk_download'));
    setActivationProvider(plan.activation_provider || 'legacy_locket');
    setProviderCategory((plan.provider_category as '1month' | '3month' | '6month' | 'yearly') || '1month');
    setWarrantyMonths(plan.warranty_months || 0);
    setWarrantyPolicy(plan.warranty_policy || '');
    setAllowExistingGold(Boolean(plan.allow_existing_gold));
    setFeaturesText(Array.isArray(plan.features) ? plan.features.join('\n') : '');
    setIsPopular(Boolean(plan.is_popular));
    setIsActive(Boolean(plan.is_active));
    setSortOrder(plan.sort_order || 0);
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Vui lòng nhập tên gói.');
      return;
    }
    if (!slug.trim()) {
      setFormError('Vui lòng nhập mã định danh (slug).');
      return;
    }
    if (editingPlan && !isPlanAvailableForNewSale(editingPlan)) {
      setFormError('Gói đã ngừng bán chỉ được xem lịch sử.');
      return;
    }
    if (!Number.isInteger(Number(durationDays)) || Number(durationDays) <= 0) {
      setFormError('Vui lòng nhập thời hạn hợp lệ.');
      return;
    }
    if (Number(priceVnd) <= 0 || Number(priceVnd) % 1000 !== 0) {
      setFormError('Giá tiền VND phải chia hết cho 1.000đ.');
      return;
    }

    const features = featuresText
      .split('\n')
      .map((f) => f.trim())
      .filter(Boolean);

    const payload = {
      service_type: serviceType,
      name: name.trim(),
      slug: slug.trim(),
      short_description: shortDescription.trim(),
      duration_days: Number(durationDays) * (serviceType === 'spotify' ? { day: 1, month: 30, year: 365 }[durationUnit] : 1),
      ...(serviceType === 'spotify' ? { duration_value: Number(durationDays), duration_unit: durationUnit } : {}),
      price_vnd: Number(priceVnd),
      price_coin: Number(priceCoin),
      product_id: productId.trim() || slug.trim(),
      supported_platforms: supportedPlatforms,
      ios_fulfillment_mode: serviceType === 'spotify' || isManualLocketProvider(activationProvider) ? (supportedPlatforms === 'android' ? 'disabled' : 'manual_contact') : iosFulfillmentMode,
      android_fulfillment_mode: serviceType === 'spotify' || isManualLocketProvider(activationProvider) ? (supportedPlatforms === 'ios' ? 'disabled' : 'manual_contact') : androidFulfillmentMode,
      activation_provider: serviceType === 'spotify' ? 'legacy_locket' : activationProvider,
      provider_category: activationProvider === 'lunakey' ? providerCategory : null,
      warranty_months: activationProvider === 'lunakey' ? (Number(warrantyMonths) || 0) : null,
      warranty_policy: activationProvider === 'lunakey' ? (warrantyPolicy.trim() || 'shop_calendar_months') : null,
      allow_existing_gold: activationProvider === 'lunakey' ? allowExistingGold : false,
      features,
      is_popular: isPopular,
      is_active: isActive,
      sort_order: Number(sortOrder),
    };

    try {
      setIsSaving(true);
      setFormError(null);
      if (editingPlan) {
        await updateAdminPlan(editingPlan.id, payload);
      } else {
        await createAdminPlan(payload);
      }
      setIsModalOpen(false);
      loadPlans();
    } catch (err: any) {
      setFormError(err.message || 'Lỗi khi lưu thông tin gói.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleStatus = async (plan: AdminPlanItem) => {
    try {
      if (!plan.is_active && !isPlanAvailableForNewSale(plan)) {
        setError('Gói đã ngừng bán không thể kích hoạt lại.');
        return;
      }
      await toggleAdminPlan(plan.id, !plan.is_active);
      loadPlans();
    } catch (err: any) {
      setError(err.message || 'Lỗi khi đổi trạng thái gói.');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingPlan) return;
    try {
      setIsDeleting(true);
      await deleteAdminPlan(deletingPlan.id);
      setDeletingPlan(null);
      loadPlans();
    } catch (err: any) {
      setError(err.message || 'Lỗi khi xóa gói.');
    } finally {
      setIsDeleting(false);
    }
  };

  const formatVnd = (amount: number = 0) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
  };

  return (
    <div className="admin-page space-y-6">
      {/* Action Header */}
      <div className="admin-page-toolbar flex items-center justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 backdrop-blur-md">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Layers className="h-5 w-5 text-amber-500" />
            <span>Quản Lý Gói Dịch Vụ Locket Gold</span>
          </h2>
          <p className="text-xs text-zinc-400">
            Cấu hình các gói thời hạn, biểu giá VND / Coin và tính năng hiển thị cho khách hàng.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadPlans}
            disabled={isLoading}
            className="rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 text-zinc-400 hover:text-white hover:border-zinc-700 transition-colors"
            title="Tải lại"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-amber-400' : ''}`} />
          </button>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2.5 text-xs font-bold text-zinc-950 transition-colors shadow-lg shadow-amber-500/10"
          >
            <Plus className="h-4 w-4" />
            <span>Thêm Gói Mới</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Plans Grid */}
      <div className="admin-card-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {isLoading ? (
          <div className="col-span-full py-12 text-center text-zinc-500">
            <Loader2 className="h-6 w-6 animate-spin text-amber-500 mx-auto mb-2" />
            <span>Đang tải danh mục gói dịch vụ...</span>
          </div>
        ) : plans.length === 0 ? (
          <div className="col-span-full py-12 text-center text-zinc-500">
            Chưa có gói dịch vụ nào được thiết lập.
          </div>
        ) : (
          visiblePlans.map((p) => (
            <div
              key={p.id}
              className={`relative flex flex-col rounded-3xl border p-6 backdrop-blur-md transition-all ${
                p.is_popular
                  ? 'border-amber-500/40 bg-zinc-900/90 shadow-xl shadow-amber-500/5'
                  : 'border-zinc-800 bg-zinc-900/70 hover:border-zinc-700'
              }`}
            >
              {p.is_popular && (
                <div className="absolute -top-3 left-6 flex items-center gap-1 rounded-full bg-amber-500 px-3 py-0.5 text-[10px] font-black uppercase text-zinc-950 shadow-md">
                  <Flame className="h-3 w-3 fill-current" />
                  <span>Phổ Biến Nhất</span>
                </div>
              )}

              <div className="flex items-start justify-between mb-3 pt-1">
                <div>
                  <h3 className="text-lg font-bold text-white">{p.name}</h3>
                  <div className="text-[11px] font-mono text-zinc-400">{p.slug}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleStatus(p)}
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold border transition-colors ${
                    p.is_active
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                      : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                  }`}
                  title="Bấm để bật/tắt hiển thị"
                >
                  {p.is_active ? 'Đang bán' : 'Tạm ẩn'}
                </button>
              </div>

              {/* Pricing */}
              <div className="my-3 rounded-2xl bg-zinc-950 border border-zinc-800/80 p-3 space-y-1">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-zinc-400">Giá VND:</span>
                  <span className="text-base font-extrabold text-white">{formatVnd(p.price_vnd)}</span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-zinc-400">Giá Coin:</span>
                  <span className="text-sm font-bold text-amber-400">{formatGroupedInteger(p.price_coin)} Coin</span>
                </div>
                <div className="flex items-baseline justify-between text-[11px] text-zinc-500 pt-1 border-t border-zinc-800/60">
                  <span>Thời hạn:</span>
                  <span className="font-semibold text-zinc-300">{p.service_type === 'spotify' ? formatSpotifyDuration(p) : `${p.duration_days} ngày`}</span>
                </div>
                <div className="flex items-baseline justify-between text-[11px] text-zinc-500">
                  <span>Nền tảng:</span>
                  <span className="font-semibold uppercase text-zinc-300">{p.service_type === 'spotify' ? 'Spotify' : p.supported_platforms}</span>
                </div>
                <div className="flex items-baseline justify-between text-[11px] text-zinc-500">
                  <span>Nguồn kích hoạt:</span>
                  <span className="font-semibold text-zinc-300">
                    {p.service_type === 'spotify' ? 'Admin xử lý Spotify' : isManualLocketProvider(p.activation_provider) ? manualLocketName(p.activation_provider) : p.activation_provider === 'lunakey' ? 'LunaKey' : 'Locket cũ'}
                  </span>
                </div>
              </div>

              {p.activation_provider === 'lunakey' && p.sellable === false && (
                <div className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-300 flex items-start gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>Chưa đủ cấu hình để mở bán: {(p.readiness_issues || []).join(', ') || 'kiểm tra cấu hình provider'}</span>
                </div>
              )}

              {/* Features List */}
              <div className="flex-1 space-y-1.5 my-3">
                <span className="text-[11px] font-semibold text-zinc-400 block">Quyền lợi gói:</span>
                {Array.isArray(p.features) && p.features.length > 0 ? (
                  p.features.map((feat, idx) => (
                    <div key={idx} className="flex items-center gap-2 text-xs text-zinc-300">
                      <Check className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                      <span>{feat}</span>
                    </div>
                  ))
                ) : (
                  <span className="text-xs text-zinc-500 italic">Chưa cấu hình tính năng</span>
                )}
              </div>

              {/* Card Actions */}
              <div className="flex items-center justify-end gap-2 pt-4 border-t border-zinc-800/80">
                <button
                  type="button"
                  onClick={() => handleOpenEdit(p)}
                  className="flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-700 hover:text-white transition-colors"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                  <span>Sửa</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setError(null); setDeletingPlan(p); }}
                  className="rounded-xl border border-zinc-800 bg-zinc-950 p-2 text-zinc-400 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400 transition-colors"
                  title="Xóa gói"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
        <AdminPagination page={page} pages={pages} total={plans.length} itemLabel="gói" onPageChange={setPage} />
      </div>

      {/* Create / Edit Plan Modal */}
      {isModalOpen && (
        <Modal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          title={editingPlan ? `Chỉnh Sửa Gói: ${editingPlan.name}` : 'Tạo Gói Dịch Vụ Mới'}
          dismissible={!isSaving}
          maxWidth="lg"
        >
          <form onSubmit={handleSavePlan} className="space-y-4 text-xs">
            <fieldset disabled={Boolean(editingPlan && !isPlanAvailableForNewSale(editingPlan))} className="space-y-4">
            {formError && (
              <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-rose-300 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="admin-plan-service" className="block text-zinc-300 font-semibold mb-1">Dịch vụ</label>
                <select id="admin-plan-service" value={activationProvider === 'manual_locket_pro' ? 'manual_locket_pro' : serviceType}
                  disabled={Boolean(editingPlan)}
                  onChange={(e) => {
                    setServiceType('locket');
                    handleProviderChange(e.target.value === 'manual_locket_pro' ? 'manual_locket_pro' : 'legacy_locket');
                  }}
                  className="mb-3 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-white">
                  <option value="locket">Locket Gold</option>
                  <option value="manual_locket_pro">{MANUAL_LOCKET_PRO_NAME}</option>
                  {serviceType === 'spotify' && <option value="spotify" disabled>Spotify Premium (đã ngừng bán)</option>}
                </select>
                {activationProvider === 'manual_locket_pro' && <p className="mb-3 text-xs text-amber-600 dark:text-amber-400">Thanh toán tự động bằng Coin/VietQR. Admin thực hiện dịch vụ sau khi đã thanh toán.</p>}
                <label htmlFor="admin-plan-name" className="block text-zinc-300 font-semibold mb-1">Tên gói *</label>
                <input
                  id="admin-plan-name"
                  type="text"
                  data-autofocus="true"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ví dụ: Gói 1 Tháng VIP"
                  required
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-zinc-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label htmlFor="admin-plan-slug" className="block text-zinc-300 font-semibold mb-1">Mã Slug *</label>
                <input
                  id="admin-plan-slug"
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="Ví dụ: monthly_vip"
                  required
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-zinc-100 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label htmlFor="admin-plan-duration" className="block text-zinc-300 font-semibold mb-1">{serviceType === 'spotify' ? 'Thời hạn Spotify *' : 'Thời hạn (ngày) *'}</label>
                {serviceType === 'spotify' && <select aria-label="Đơn vị thời hạn Spotify" value={durationUnit} onChange={(e) => setDurationUnit(e.target.value as typeof durationUnit)} className="mb-2 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100"><option value="day">Ngày</option><option value="month">Tháng</option><option value="year">Năm</option></select>}
                <input
                  id="admin-plan-duration"
                  type="number"
                  min="1"
                  value={durationDays}
                  onChange={(e) => setDurationDays(e.target.value === '' ? '' : Number(e.target.value))}
                  readOnly={activationProvider === 'lunakey'}
                  required
                  className={`w-full rounded-xl border border-zinc-800 px-3.5 py-2.5 text-zinc-100 focus:outline-none focus:border-amber-500 ${
                    activationProvider === 'lunakey' ? 'cursor-not-allowed bg-zinc-900 text-zinc-400' : 'bg-zinc-950'
                  }`}
                />
              </div>

              <div>
                <label htmlFor="admin-plan-price-vnd" className="block text-zinc-300 font-semibold mb-1">Giá VND (chia hết 1000) *</label>
                <input
                  id="admin-plan-price-vnd"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9.]*"
                  value={priceVnd === '' ? '' : formatGroupedInteger(priceVnd)}
                  onChange={(e) => setPriceVnd(e.target.value === '' ? '' : parseGroupedInteger(e.target.value))}
                  required
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-zinc-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label htmlFor="admin-plan-price-coin" className="block text-zinc-300 font-semibold mb-1">Giá Coin *</label>
                <input
                  id="admin-plan-price-coin"
                  type="text"
                  readOnly
                  value={priceVnd === '' ? '' : formatGroupedInteger(priceCoin)}
                  title="Tự động tính theo tỷ lệ 1 Coin = 1.000 VND"
                  className="w-full cursor-not-allowed rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-zinc-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                {serviceType !== 'spotify' && <><label htmlFor="admin-plan-platforms" className="block text-zinc-300 font-semibold mb-1">Nền tảng hỗ trợ</label>
                <select
                  id="admin-plan-platforms"
                  value={supportedPlatforms}
                  onChange={(e) => {
                    const next = e.target.value as 'all' | 'ios' | 'android';
                    setSupportedPlatforms(next);
                    if (next === 'ios') {
                      setIosFulfillmentMode(isManualLocketProvider(activationProvider) ? 'manual_contact' : iosFulfillmentMode === 'disabled' ? 'auto_activation' : iosFulfillmentMode);
                      setAndroidFulfillmentMode('disabled');
                    } else if (next === 'android') {
                      setIosFulfillmentMode('disabled');
                      setAndroidFulfillmentMode(isManualLocketProvider(activationProvider) ? 'manual_contact' : androidFulfillmentMode === 'disabled' ? 'apk_download' : androidFulfillmentMode);
                    } else {
                      setIosFulfillmentMode(isManualLocketProvider(activationProvider) ? 'manual_contact' : iosFulfillmentMode === 'disabled' ? 'auto_activation' : iosFulfillmentMode);
                      setAndroidFulfillmentMode(isManualLocketProvider(activationProvider) ? 'manual_contact' : androidFulfillmentMode === 'disabled' ? 'apk_download' : androidFulfillmentMode);
                    }
                  }}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-zinc-100 focus:outline-none focus:border-amber-500"
                >
                  <option value="all">Tất cả (iOS & Android)</option>
                  <option value="ios">Chỉ iOS</option>
                  <option value="android">Chỉ Android</option>
                </select>
                </>}
              </div>

              <div>
                <label htmlFor="admin-plan-sort-order" className="block text-zinc-300 font-semibold mb-1">Thứ tự hiển thị (Sort Order)</label>
                <input
                  id="admin-plan-sort-order"
                  type="number"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(parseInt(e.target.value, 10) || 0)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-zinc-100 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            {serviceType !== 'spotify' && <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-zinc-800 bg-zinc-950/40 p-3">
              <div>
                <label htmlFor="admin-plan-ios-mode" className="block text-zinc-300 font-semibold mb-1">Luồng xử lý iOS</label>
                <select
                  id="admin-plan-ios-mode"
                  value={iosFulfillmentMode}
                  disabled={supportedPlatforms === 'android' || isManualLocketProvider(activationProvider)}
                  onChange={(e) => setIosFulfillmentMode(e.target.value as typeof iosFulfillmentMode)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-zinc-100 disabled:opacity-50 focus:outline-none focus:border-amber-500"
                >
                  <option value="auto_activation">Kích hoạt tự động</option>
                  <option value="manual_contact">Gửi liên hệ cho Admin</option>
                  <option value="disabled">Không hỗ trợ</option>
                </select>
              </div>
              <div>
                <label htmlFor="admin-plan-android-mode" className="block text-zinc-300 font-semibold mb-1">Luồng xử lý Android</label>
                <select
                  id="admin-plan-android-mode"
                  value={androidFulfillmentMode}
                  disabled={supportedPlatforms === 'ios' || isManualLocketProvider(activationProvider)}
                  onChange={(e) => setAndroidFulfillmentMode(e.target.value as typeof androidFulfillmentMode)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-zinc-100 disabled:opacity-50 focus:outline-none focus:border-amber-500"
                >
                  <option value="apk_download">Cấp link tải APK</option>
                  <option value="manual_contact">Gửi liên hệ cho Admin</option>
                  <option value="disabled">Không hỗ trợ</option>
                </select>
              </div>
              <p className="sm:col-span-2 text-[11px] leading-relaxed text-zinc-500">
                VPN/Pro nên chọn “Gửi liên hệ cho Admin”. Gói Android tải file chọn “Cấp link tải APK”. Chỉ luồng tự động mới vào hàng đợi kích hoạt Locket.
              </p>
            </div>

            <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/40 p-3">
              <div>
                <label htmlFor="admin-plan-provider" className="block text-zinc-300 font-semibold mb-1">Nguồn kích hoạt (Provider)</label>
                <select
                  id="admin-plan-provider"
                  value={activationProvider}
                  disabled={activationProvider === 'manual_locket_pro' || Boolean(editingPlan && !isPlanAvailableForNewSale(editingPlan))}
                  onChange={(e) => handleProviderChange(e.target.value as typeof activationProvider)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-zinc-100 focus:outline-none focus:border-amber-500"
                >
                  <option value="legacy_locket">Locket cũ (hàng đợi tài khoản)</option>
                  <option value="manual_locket_pro">{MANUAL_LOCKET_PRO_NAME}</option>
                  {activationProvider === 'manual_locket' && <option value="manual_locket" disabled>{MANUAL_LOCKET_NAME} (đã ngừng bán)</option>}
                  <option value="lunakey">LunaKey (API bên thứ ba)</option>
                </select>
              </div>

              {isManualLocketProvider(activationProvider) && <p className="text-xs text-amber-400">{manualLocketWaitMessage(activationProvider)} Tra cứu trực tiếp tài khoản Locket; cần cấu hình nguồn tra cứu trước khi mở bán. Không tự mua hoặc kích hoạt qua API.</p>}
              {activationProvider === 'lunakey' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="admin-plan-provider-category" className="block text-zinc-300 font-semibold mb-1">Gói LunaKey (API bên thứ 3)</label>
                      <select
                        id="admin-plan-provider-category"
                        value={providerCategory}
                        onChange={(e) => handleLunaKeyCategoryChange(e.target.value as any)}
                        className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-zinc-100 focus:outline-none focus:border-amber-500"
                      >
                        <option value="1month">1 Tháng (30 ngày, BH 1T - Giá sỉ: 5.000đ)</option>
                        <option value="3month">3 Tháng (90 ngày, BH 1T - Giá sỉ: 8.000đ)</option>
                        <option value="6month">6 Tháng (180 ngày, BH 2T - Giá sỉ: 9.000đ)</option>
                        <option value="yearly">1 Năm (365 ngày, BH 2T - Giá sỉ: 10.000đ)</option>
                      </select>
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Hệ thống tự động map mã gói sang API LunaKey. Giá bán lẻ cho khách bạn tự điều chỉnh ở ô Giá VND ở trên.
                      </p>
                    </div>
                    <div>
                      <label htmlFor="admin-plan-warranty-months" className="block text-zinc-300 font-semibold mb-1">Bảo hành (tháng)</label>
                      <input
                        id="admin-plan-warranty-months"
                        type="number"
                        min="0"
                        max="120"
                        value={warrantyMonths}
                        onChange={(e) => setWarrantyMonths(parseInt(e.target.value, 10) || 0)}
                        className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-zinc-100 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="admin-plan-warranty-policy" className="block text-zinc-300 font-semibold mb-1">Chính sách bảo hành</label>
                    <input
                      id="admin-plan-warranty-policy"
                      type="text"
                      value={warrantyPolicy}
                      onChange={(e) => setWarrantyPolicy(e.target.value)}
                      placeholder="Ví dụ: shop_calendar_months (bắt buộc nếu bán kèm bảo hành)"
                      className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-zinc-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer select-none text-zinc-300">
                    <input
                      type="checkbox"
                      checked={allowExistingGold}
                      onChange={(e) => setAllowExistingGold(e.target.checked)}
                      className="h-4 w-4 rounded border-zinc-700 bg-zinc-950 text-amber-500 focus:ring-amber-500"
                    />
                    <span>Cho phép mua khi tài khoản đang có Gold (chỉ bật sau khi đã xác nhận chính sách gia hạn)</span>
                  </label>
                  <p className="text-[11px] leading-relaxed text-amber-400/80">
                    Gói LunaKey sẽ không bán được nếu thiếu API key, thiếu category, hoặc bật bảo hành mà chưa có chính sách. Hạn Gold hiển thị riêng, không lấy từ số tháng bảo hành.
                  </p>
                </>
              )}
            </div>

            </>}

            <div>
              <label htmlFor="admin-plan-features" className="block text-zinc-300 font-semibold mb-1">
                Danh sách tính năng (Mỗi dòng một tính năng)
              </label>
              <textarea
                id="admin-plan-features"
                value={featuresText}
                onChange={(e) => setFeaturesText(e.target.value)}
                placeholder="Tính năng 1&#10;Tính năng 2&#10;Tính năng 3"
                rows={3}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-zinc-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="flex items-center gap-6 pt-1">
              <label className="flex items-center gap-2 cursor-pointer select-none text-zinc-300">
                <input
                  type="checkbox"
                  checked={isPopular}
                  onChange={(e) => setIsPopular(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-700 bg-zinc-950 text-amber-500 focus:ring-amber-500"
                />
                <span>Đánh dấu gói Phổ Biến (Highlight)</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer select-none text-zinc-300">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-700 bg-zinc-950 text-amber-500 focus:ring-amber-500"
                />
                <span>Kích hoạt bán gói</span>
              </label>
            </div>

            </fieldset>
            <div className="sticky bottom-0 z-10 -mx-1 flex justify-end gap-2.5 border-t border-zinc-800 bg-zinc-900/95 px-1 pb-1 pt-3 backdrop-blur">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                disabled={isSaving}
                className="rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-700"
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                disabled={isSaving || Boolean(editingPlan && !isPlanAvailableForNewSale(editingPlan))}
                className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-5 py-2.5 text-xs font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
              >
                {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{editingPlan ? 'Lưu Thay Đổi' : 'Tạo Gói Mới'}</span>
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Delete Confirmation Dialog */}
      {deletingPlan && (
        <ConfirmDialog error={error}
          isOpen={Boolean(deletingPlan)}
          onClose={() => setDeletingPlan(null)}
          onConfirm={handleDeleteConfirm}
          title="Xóa Gói Dịch Vụ"
          message={`Bạn có chắc chắn muốn xóa gói "${deletingPlan.name}"? Gói sẽ được ẩn khỏi hệ thống.`}
          confirmText="Xác nhận xóa"
          isDanger={true}
          isLoading={isDeleting}
        />
      )}
    </div>
  );
};
