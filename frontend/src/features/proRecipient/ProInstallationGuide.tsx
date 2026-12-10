import React from 'react';
import {Link2} from 'lucide-react';
import {IphoneInstallationSteps} from '../../components/dns/IphoneInstallationSteps';

export const ProInstallationGuide: React.FC<{status: string; platform: string}> = ({status, platform}) => {
  if (platform !== 'ios' || !['paid', 'processing', 'completed'].includes(status)) return null;
  return (
    <section aria-label="Hướng dẫn cài đặt Pro" className="min-w-0 space-y-3 text-left [overflow-wrap:anywhere]">
      <div role="status" className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100 sm:p-4">
        <Link2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400"/>
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-bold">{status === 'completed' ? 'Admin đã xác nhận gửi link DNS' : 'Admin sẽ gửi cho bạn một link DNS'}</p>
          <p className="text-xs leading-5">{status === 'completed' ? 'Kiểm tra tin nhắn Zalo/Facebook bạn đã cung cấp để lấy link DNS và cài đặt theo 4 bước bên dưới.' : 'Link DNS sẽ được gửi qua Zalo/Facebook bạn đã cung cấp. Khi nhận được link, hãy mở bằng Safari trên iPhone và làm theo 4 bước bên dưới.'}</p>
        </div>
      </div>
      <h4 className="text-sm font-bold text-zinc-900 dark:text-white">Hướng dẫn cài DNS Locket Gold Pro trên iPhone</h4>
      <IphoneInstallationSteps linkSource="admin" collapsible={false} />
      <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">Chưa nhận được link hoặc cài xong chưa thấy Gold? Liên hệ admin qua Zalo/Facebook kèm mã đơn; bạn không cần thanh toán lại.</p>
    </section>
  );
};
