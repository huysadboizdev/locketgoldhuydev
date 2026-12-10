import React from 'react';
import {IphoneInstallationSteps} from '../../components/dns/IphoneInstallationSteps';

export const ProInstallationGuide: React.FC<{status: string; platform: string}> = ({status, platform}) => {
  if (platform !== 'ios' || !['paid', 'processing', 'completed'].includes(status)) return null;
  return (
    <section aria-label="Hướng dẫn cài đặt Pro" className="min-w-0 space-y-3 text-left [overflow-wrap:anywhere]">
      <h4 className="text-sm font-bold text-zinc-900 dark:text-white">Hướng dẫn cài đặt Locket Gold Pro trên iPhone</h4>
      <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
        {status === 'completed' ? 'Admin đã xác nhận bàn giao. Kiểm tra link trong Zalo/Facebook bạn đã đăng ký.' : 'Đơn đã thanh toán, đang chờ admin cấp link. Chỉ bắt đầu cài đặt sau khi nhận được link từ admin.'}
        {' '}Hoàn tất đơn trên web chưa thay thế bước cài đặt trên máy của bạn.
      </p>
      <IphoneInstallationSteps linkSource="admin" />
      <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">Chưa nhận được link hoặc cài xong chưa thấy Gold? Liên hệ admin qua Zalo/Facebook kèm mã đơn; bạn không cần thanh toán lại.</p>
    </section>
  );
};
