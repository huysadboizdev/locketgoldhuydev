import React, {useState, useEffect} from 'react';
import type {ActivationOrder, PublicDnsConfig} from '../../types/api';
import {fetchPlatformConfig, createMobileconfigDownloadTicket, createApkDownloadTicket} from '../../api/endpoints';
import {isManualLocketProvider, manualLocketName, manualLocketWaitMessage} from '../../utils/manualLocket';
import {SPOTIFY_WAIT_MESSAGE, SPOTIFY_CONTACT_MESSAGE, SPOTIFY_NO_CONTACT_MESSAGE} from '../../utils/spotify';
import {formatAccount, orderStatusLabel, maskZalo} from '../../utils/activationOrderPresentation';
import {CheckCircle2, Clock, Apple, Smartphone, Copy, Check, Download, Loader2, X, ExternalLink, RefreshCw} from 'lucide-react';
import {ModalPortal} from '../../components/common/ModalPortal';
import {LUNAKEY_DNS_MOBILECONFIG_URL} from '../../components/dns/DnsInstructionsCard';
import {useGuideProgress} from '../../features/purchaseGuide/PurchaseGuideProvider';
import {useSeasonalCheckoutLock} from '../../features/seasonal/SeasonalProvider';
import {ProInstallationGuide} from '../../features/proRecipient/ProInstallationGuide';

export const ActivationOrderDetails: React.FC<{selectedOrder: ActivationOrder; onClose: () => void; service?: 'locket' | 'spotify'; error?: string; onRefresh?: () => void}> = ({selectedOrder, onClose, service = 'locket', error, onRefresh}) => {
  const [platformConfig, setPlatformConfig] = useState<PublicDnsConfig | null>(null);
  useSeasonalCheckoutLock(true);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const [isCreatingTicket, setIsCreatingTicket] = useState(false);
  const [ticketError, setTicketError] = useState<string | null>(null);
  useGuideProgress({source: 'activation', stage: 'completed', orderStatus: selectedOrder.status});

  useEffect(() => {
    fetchPlatformConfig()
      .then((res) => {
        if (res && res.success) {
          setPlatformConfig(res.dns);
        }
      })
      .catch(() => {});
  }, []);

  const handleCopy = (text: string, label: string) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(
      () => {
        setCopiedLabel(label);
        setTimeout(() => setCopiedLabel(null), 2500);
      },
      () => {}
    );
  };

  const handleDownloadTicket = async (order: ActivationOrder) => {
    setIsCreatingTicket(true);
    setTicketError(null);
    try {
      const param = { activationOrderId: order.id, clientId: order.queue_client_id || undefined };
      let res;
      if (order.platform === 'ios') {
        res = await createMobileconfigDownloadTicket(param);
      } else {
        res = await createApkDownloadTicket(param);
      }

      if (res && res.success && res.download_url) {
        window.location.href = res.download_url;
      } else {
        setTicketError(res.msg || 'Không thể tạo vé tải.');
      }
    } catch (err: any) {
      setTicketError(err.message || 'Lỗi khi yêu cầu vé tải.');
    } finally {
      setIsCreatingTicket(false);
    }
  };

  return (
        <ModalPortal
          isOpen
          onClose={() => onClose()}
          ariaLabelledBy="user-order-detail-title"
          className="max-w-lg !rounded-3xl !border !border-zinc-200 dark:!border-zinc-800"
          backdropClassName="bg-black/50 backdrop-blur-sm"
        >
          <div className="min-w-0 space-y-5 p-5 [overflow-wrap:anywhere] sm:p-7">
            {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
            {onRefresh && <button type="button" onClick={onRefresh} className="flex items-center gap-2 text-xs font-bold text-zinc-500"><RefreshCw className="h-4 w-4" />Làm mới chi tiết</button>}
            <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
              <div>
                <h4 id="user-order-detail-title" className="text-base font-bold text-zinc-900 dark:text-white">
                  Chi tiết đơn #{selectedOrder.id}
                </h4>
                <p className="text-xs text-zinc-500">
                  Thời gian tạo: {new Date(selectedOrder.created_at * 1000).toLocaleString('vi-VN')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onClose()}
                className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 hover:text-zinc-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Order snapshot summary */}
            <div className="rounded-2xl border border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-4 space-y-2 text-xs [&>div]:flex-col [&>div]:gap-1 [&>div>span]:min-w-0 [&>div>span:first-child]:shrink-0 sm:[&>div]:flex-row sm:[&>div]:gap-3 sm:[&>div>span:last-child]:text-right">
              <div className="flex justify-between">
                <span className="text-zinc-500">Gói dịch vụ:</span>
                <span className="font-bold text-zinc-900 dark:text-white">{selectedOrder.plan_name_snapshot} ({selectedOrder.duration_days_snapshot} ngày)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Thông tin tài khoản:</span>
                <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                  {formatAccount(selectedOrder)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">{service === 'spotify' ? 'Dịch vụ:' : 'Thiết bị:'}</span>
                <span className="font-semibold text-zinc-800 dark:text-zinc-200 uppercase">
                  {service === 'spotify' ? 'Spotify Premium' : selectedOrder.platform === 'ios' ? 'iPhone/iPad (iOS)' : 'Android'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Giá thanh toán:</span>
                <span className="font-bold text-zinc-900 dark:text-white">
                  {selectedOrder.is_free_trial ? 'Dùng thử miễn phí · 0đ' : `${new Intl.NumberFormat('vi-VN').format(selectedOrder.price_vnd_snapshot)} đ (${new Intl.NumberFormat('vi-VN').format(selectedOrder.price_coin_snapshot)} Coin)`}
                </span>
              </div>
              <div className="flex justify-between pt-1 border-t border-zinc-200/50 dark:border-zinc-800">
                <span className="text-zinc-500">Trạng thái:</span>
                <span className="font-bold text-amber-600 dark:text-amber-400 uppercase">
                  {orderStatusLabel(selectedOrder)}
                </span>
              </div>
              {selectedOrder.provider === 'lunakey' && selectedOrder.warranty_months_snapshot ? (
                <div className="flex justify-between">
                  <span className="text-zinc-500">Bảo hành (theo shop):</span>
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                    {selectedOrder.warranty_months_snapshot} tháng
                  </span>
                </div>
              ) : null}
              {selectedOrder.provider === 'lunakey' && selectedOrder.provider_profile?.gold_expiry ? (
                <div className="flex justify-between">
                  <span className="text-zinc-500">Hạn Gold (nhà cung cấp):</span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {new Date(selectedOrder.provider_profile.gold_expiry).toLocaleString('vi-VN')}
                  </span>
                </div>
              ) : null}
            </div>

            {/* Fulfillment Specific Guides */}
            {selectedOrder.provider === 'lunakey' ? (
              /* LUNAKEY VIEW — requires DNS mobileconfig */
              <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-amber-200/50 dark:border-amber-900/40 pb-2">
                  <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-bold text-xs">
                    {selectedOrder.status === 'completed' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    ) : ['failed', 'refunded', 'cancelled'].includes(selectedOrder.status) ? (
                      <Clock className="h-4 w-4" />
                    ) : (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    )}
                    <span>Kích hoạt qua LunaKey</span>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                    Yêu cầu DNS Profile
                  </span>
                </div>
                <p className="text-xs text-zinc-600 dark:text-zinc-300">
                  {selectedOrder.status === 'completed'
                    ? 'Tài khoản Locket của bạn đã được kích hoạt Gold trên hệ thống. Để hiển thị huy hiệu Gold trên iPhone, bạn BẮT BUỘC phải cài đặt cấu hình DNS và bật tin cậy chứng chỉ LocketGold CA.'
                    : selectedOrder.status === 'failed'
                    ? 'Đơn đã thanh toán nhưng chưa kích hoạt được. Đội ngũ hỗ trợ sẽ kiểm tra và xử lý; bạn không cần thanh toán lại.'
                    : selectedOrder.status === 'refunded'
                    ? 'Đơn đã được hoàn Coin. Bạn không cần thanh toán lại; liên hệ shop nếu cần hỗ trợ thêm.'
                    : selectedOrder.status === 'cancelled'
                    ? 'Đơn đã bị hủy. Vui lòng liên hệ hỗ trợ nếu bạn muốn tạo đơn mới.'
                    : 'Đơn đã thanh toán và đang được xử lý qua nguồn kích hoạt. Trạng thái sẽ tự động cập nhật.'}
                </p>

                {selectedOrder.status === 'completed' && (
                  <div className="rounded-xl border border-amber-300/50 bg-white/80 dark:bg-zinc-900/80 p-3 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-900 dark:text-white">
                      <Apple className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                      <span>Cài đặt cấu hình DNS để nhận Gold trên iPhone</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={LUNAKEY_DNS_MOBILECONFIG_URL}
                        download="dns.mobileconfig"
                        className="gold-primary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold shadow-sm"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Tải Cấu Hình DNS</span>
                      </a>
                      <a
                        href="/dns"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="gold-secondary inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Xem hướng dẫn 3 bước</span>
                      </a>
                    </div>
                  </div>
                )}

                {selectedOrder.warranty_months_snapshot ? (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Bảo hành hiển thị theo chính sách của shop: <strong>{selectedOrder.warranty_months_snapshot} tháng</strong>. Hạn Gold do nhà cung cấp quyết định và hiển thị riêng khi có thông tin.
                  </p>
                ) : null}
              </div>
            ) : selectedOrder.fulfillment_mode_snapshot === 'manual_contact' ? (
              <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 p-4 space-y-3">
                <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-bold text-xs">
                  <CheckCircle2 className="h-4 w-4" /> Đơn do Admin xử lý
                </div>
                {isManualLocketProvider(selectedOrder.activation_provider_snapshot) && <>
                  <p className="text-xs font-bold text-amber-700 dark:text-amber-300">{manualLocketName(selectedOrder.activation_provider_snapshot)}</p>
                  <p className="text-xs text-zinc-600 dark:text-zinc-300">{selectedOrder.status === 'completed' ? (selectedOrder.activation_provider_snapshot === 'manual_locket_pro' ? 'Admin đã xác nhận cấp link tải/cài đặt qua Zalo/Facebook bạn đã cung cấp. Vui lòng kiểm tra tin nhắn và làm theo hướng dẫn bên dưới.' : 'Admin đã xác nhận bàn giao DNS trực tiếp. Vui lòng kiểm tra Zalo/Facebook của bạn.') : ['paid', 'processing'].includes(selectedOrder.status) ? manualLocketWaitMessage(selectedOrder.activation_provider_snapshot) : `Trạng thái đơn: ${orderStatusLabel(selectedOrder)}.`}</p>
                </>}
                {!isManualLocketProvider(selectedOrder.activation_provider_snapshot) && <p className="text-xs text-zinc-600 dark:text-zinc-300">
                  {selectedOrder.service_type_snapshot === 'spotify'
                    ? (['paid', 'processing'].includes(selectedOrder.status) ? SPOTIFY_WAIT_MESSAGE : `Trạng thái đơn Spotify: ${orderStatusLabel(selectedOrder)}.`)
                    : <>Admin sẽ chủ động liên hệ qua số Zalo <strong>{maskZalo(selectedOrder.contact_zalo)}</strong> hoặc liên kết Facebook bạn đã cung cấp để hỗ trợ kích hoạt.</>}
                </p>}
                {selectedOrder.service_type_snapshot === 'spotify' && <>
                  <p className="text-xs text-zinc-600 dark:text-zinc-300">{selectedOrder.contact_zalo || selectedOrder.contact_facebook ? SPOTIFY_CONTACT_MESSAGE : SPOTIFY_NO_CONTACT_MESSAGE}</p>
                  <a className="text-xs text-emerald-600 hover:underline" href={`https://open.spotify.com/user/${encodeURIComponent(selectedOrder.spotify_uid || '')}`} target="_blank" rel="noopener noreferrer">Mở hồ sơ Spotify: {selectedOrder.spotify_uid}</a>
                </>}
                {selectedOrder.contact_facebook && (
                  <a href={selectedOrder.contact_facebook} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline">
                    <span>Mở liên kết Facebook đã gửi</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                {selectedOrder.admin_note && (
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-3 text-xs">
                    <span className="font-semibold text-zinc-700 dark:text-zinc-300">Ghi chú từ Admin:</span>
                    <p className="mt-1 text-zinc-600 dark:text-zinc-400">{selectedOrder.admin_note}</p>
                  </div>
                )}
                {selectedOrder.activation_provider_snapshot === 'manual_locket_pro' && <ProInstallationGuide status={selectedOrder.status} platform={selectedOrder.platform} />}
              </div>
            ) : selectedOrder.fulfillment_mode_snapshot === 'apk_download' ? (
              /* APK DOWNLOAD VIEW - No DNS hostname, only APK download & install warning */
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-emerald-200/50 dark:border-emerald-900/40 pb-2">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-xs">
                    <Smartphone className="h-4 w-4" />
                    <span>Cài đặt ứng dụng Android (APK)</span>
                  </div>
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">Không cần DNS</span>
                </div>

                <p className="text-xs text-zinc-600 dark:text-zinc-300">
                  Gói dịch vụ đã sẵn sàng. Tải tệp APK bên dưới và bật quyền <strong>Cho phép cài đặt từ nguồn không xác định</strong> trong cài đặt thiết bị để cài đặt ứng dụng.
                </p>

                {selectedOrder.status === 'completed' && (
                  <button
                    type="button"
                    disabled={isCreatingTicket}
                    onClick={() => handleDownloadTicket(selectedOrder)}
                    className="gold-primary w-full rounded-xl py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 transition-all"
                  >
                    {isCreatingTicket ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    <span>Tải ứng dụng Locket Gold APK</span>
                  </button>
                )}

                <div className="rounded-xl border border-amber-300/40 bg-amber-50/60 dark:bg-amber-950/30 p-2.5 text-[11px] text-amber-700 dark:text-amber-400">
                  Lưu ý: Nếu đã cài Locket từ Google Play Store, hãy gỡ cài đặt trước khi cài đặt tệp APK này.
                </div>
              </div>
            ) : selectedOrder.platform === 'ios' ? (
              /* iOS DNS GUIDE (auto_activation) */
              <div className="rounded-2xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/40 dark:bg-sky-950/20 p-4 space-y-3">
                <div className="flex items-center gap-2 text-sky-700 dark:text-sky-300 font-bold text-xs">
                  <Apple className="h-4 w-4" />
                  <span>Cài đặt cho iPhone / iPad (iOS)</span>
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] text-zinc-500 font-medium">Hostname DNS NextDNS:</span>
                  <div className="flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5">
                    <code className="text-xs font-mono font-bold text-sky-700 dark:text-sky-300 flex-1">
                      {platformConfig?.hostname || 'Chưa cấu hình DNS'}
                    </code>
                    {platformConfig?.hostname && (
                      <button
                        type="button"
                        onClick={() => handleCopy(platformConfig.hostname!, 'modal_ios')}
                        className="p-1 rounded text-zinc-400 hover:text-zinc-700"
                      >
                        {copiedLabel === 'modal_ios' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </div>
                </div>

                {selectedOrder.status === 'completed' && (
                  <button
                    type="button"
                    disabled={isCreatingTicket}
                    onClick={() => handleDownloadTicket(selectedOrder)}
                    className="gold-primary w-full rounded-xl py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 transition-all"
                  >
                    {isCreatingTicket ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    <span>Cài đặt Profile DNS NextDNS</span>
                  </button>
                )}
              </div>
            ) : (
              /* Android DNS GUIDE (auto_activation) */
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-3">
                <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-xs">
                  <Smartphone className="h-4 w-4" />
                  <span>Cài đặt Private DNS cho Android</span>
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] text-zinc-500 font-medium">Tên máy chủ Private DNS:</span>
                  <div className="flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5">
                    <code className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-300 flex-1">
                      {platformConfig?.hostname || 'Chưa cấu hình DNS'}
                    </code>
                    {platformConfig?.hostname && (
                      <button
                        type="button"
                        onClick={() => handleCopy(platformConfig.hostname!, 'modal_and')}
                        className="p-1 rounded text-zinc-400 hover:text-zinc-700"
                      >
                        {copiedLabel === 'modal_and' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {ticketError && (
              <p className="text-xs text-rose-500">{ticketError}</p>
            )}

            <button
              type="button"
              onClick={() => onClose()}
              className="gold-secondary w-full rounded-2xl border py-2.5 text-xs font-bold"
            >
              Đóng
            </button>
          </div>
        </ModalPortal>
  );
};
