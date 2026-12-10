import {useId, useState} from 'react';
import {ChevronDown} from 'lucide-react';

interface IphoneInstallationStepsProps {
  linkSource?: 'download' | 'admin';
  collapsible?: boolean;
}

export function IphoneInstallationSteps({linkSource = 'download', collapsible = true}: IphoneInstallationStepsProps) {
  const id = useId();
  const [expandedStep, setExpandedStep] = useState<number | null>(0);
  const adminLink = linkSource === 'admin';
  const steps = [
    {
      title: adminLink ? 'Mở link DNS admin gửi bằng Safari' : 'Mở link cài đặt bằng Safari',
      path: adminLink ? 'Link DNS từ Admin → Safari → Cho phép' : 'Safari → Tải Cấu Hình → Cho phép',
      description: adminLink
        ? 'Mở link DNS admin gửi qua Zalo/Facebook bằng Safari trên iPhone. Chọn tải hồ sơ cấu hình và bấm “Cho phép” khi được hỏi.'
        : 'Mở trang web này bằng trình duyệt Safari trên iPhone, bấm “Tải Cấu Hình” rồi chọn “Cho phép” để tải hồ sơ về máy.',
      note: 'Nếu đang xem trong Zalo hoặc Messenger, sao chép liên kết rồi mở bằng Safari.',
    },
    {
      title: 'Cài đặt hồ sơ cấu hình',
      path: 'Cài đặt → Đã tải hồ sơ → Cài đặt',
      description: 'Trong ứng dụng Cài đặt, mở “Đã tải hồ sơ”, bấm “Cài đặt” ở góc trên bên phải, nhập mật mã máy khi được hỏi rồi xác nhận cài đặt. Nếu không thấy hồ sơ: Cài đặt → Cài đặt chung → Quản lý VPN & Thiết bị.',
      note: 'Mật mã mở khóa máy chỉ nhập trong ứng dụng Cài đặt của iPhone.',
    },
    {
      title: 'Bật tin cậy chứng chỉ',
      path: 'Cài đặt → Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng nhận',
      description: adminLink
        ? 'Ở cuối trang Giới thiệu, mở “Cài đặt tin cậy chứng nhận” và bật tin cậy cho đúng chứng chỉ Locket Gold mà admin hướng dẫn.'
        : 'Ở cuối trang Giới thiệu, mở “Cài đặt tin cậy chứng nhận”, bật tin cậy cho chứng chỉ LocketGold CA và xác nhận khi iPhone hỏi.',
      note: 'Nếu tên chứng chỉ không khớp hoặc không thấy chứng chỉ, liên hệ admin để kiểm tra.',
    },
    {
      title: 'Xóa app Locket rồi tải lại',
      path: 'Xóa Locket → App Store → Tải lại → Đăng nhập tài khoản cũ',
      description: 'Sau khi cài hồ sơ và bật tin cậy, xóa hẳn Locket rồi tải lại từ App Store. Đăng nhập đúng tài khoản đã nhận Gold để kiểm tra.',
      note: 'Hãy chắc chắn bạn đăng nhập lại được tài khoản trước khi xóa. Chỉ tắt rồi mở app chưa thay thế bước cài lại.',
    },
  ];

  return <ol aria-label="Bốn bước cài đặt trên iPhone" className="min-w-0 space-y-2 text-left [overflow-wrap:anywhere]">
    {steps.map((step, index) => {
      const expanded = !collapsible || expandedStep === index;
      const panelId = `${id}-step-${index}`;
      return <li key={step.title} className="min-w-0 overflow-hidden rounded-2xl border border-amber-200 bg-white dark:border-amber-900/60 dark:bg-zinc-950/50">
        <h5>
          {collapsible ? <button type="button" id={`${panelId}-toggle`} aria-expanded={expanded} aria-controls={panelId}
            onClick={() => setExpandedStep(expanded ? null : index)}
            className="flex min-h-12 w-full items-center gap-3 p-3 text-left text-xs font-bold text-zinc-900 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-500 dark:text-white sm:p-4">
            <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">{index + 1}</span>
            <span className="min-w-0 flex-1">{step.title}</span>
            <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 text-amber-600 transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </button> : <span id={`${panelId}-toggle`} className="flex items-center gap-3 p-3 text-xs font-bold text-zinc-900 dark:text-white sm:p-4">
            <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">{index + 1}</span>
            <span className="min-w-0 flex-1">{step.title}</span>
          </span>}
        </h5>
        <div id={panelId} aria-labelledby={`${panelId}-toggle`} hidden={!expanded} className="space-y-2 px-3 pb-3 sm:px-4 sm:pb-4">
          <p className="rounded-lg bg-amber-50 p-2 text-[11px] font-semibold leading-relaxed text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{step.path}</p>
          <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">{step.description}</p>
          <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">{step.note}</p>
        </div>
      </li>;
    })}
  </ol>;
}
