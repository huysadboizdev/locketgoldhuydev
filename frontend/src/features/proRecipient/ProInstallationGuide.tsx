import React from 'react';

const steps = [
  {
    title: 'Mở link admin cấp bằng Safari',
    path: 'Link từ Admin → Safari → Cho phép',
    description: 'Sau khi admin bàn giao link tải/cài đặt qua Zalo/Facebook, mở link đó bằng Safari trên iPhone. Chọn tải hồ sơ cấu hình rồi bấm “Cho phép” khi iPhone hỏi.',
    note: 'Nếu đang xem trong Zalo, Messenger hoặc trình duyệt khác, sao chép link và mở bằng Safari.',
  },
  {
    title: 'Cài đặt hồ sơ cấu hình',
    path: 'Cài đặt → Đã tải hồ sơ → Cài đặt',
    description: 'Mở ứng dụng Cài đặt, chọn “Đã tải hồ sơ” dưới tên Apple ID, bấm “Cài đặt” ở góc trên bên phải và xác nhận theo yêu cầu trên iPhone. Nếu không thấy mục này: Cài đặt → Cài đặt chung → Quản lý VPN & Thiết bị.',
    note: 'Mật mã mở khóa máy chỉ nhập trong ứng dụng Cài đặt của iPhone.',
  },
  {
    title: 'Bật tin cậy chứng chỉ',
    path: 'Cài đặt → Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng nhận',
    description: 'Kéo xuống cuối trang Giới thiệu, mở “Cài đặt tin cậy chứng nhận” và bật tin cậy cho đúng chứng chỉ Locket Gold mà admin hướng dẫn.',
    note: 'Nếu tên chứng chỉ không khớp hoặc không thấy chứng chỉ, gửi ảnh cho admin để kiểm tra.',
  },
  {
    title: 'Xóa app Locket rồi tải lại',
    path: 'Xóa Locket → App Store → Tải lại → Đăng nhập tài khoản cũ',
    description: 'Sau khi cài hồ sơ và bật tin cậy, xóa hẳn ứng dụng Locket rồi tải lại từ App Store. Đăng nhập đúng tài khoản Locket đã gửi cho admin để kiểm tra Gold.',
    note: 'Hãy chắc chắn bạn đăng nhập lại được tài khoản trước khi xóa. Chỉ tắt rồi mở app có thể chưa nhận cấu hình mới.',
  },
];

export const ProInstallationGuide: React.FC<{status: string; platform: string}> = ({status, platform}) => {
  if (platform !== 'ios' || !['paid', 'processing', 'completed'].includes(status)) return null;
  return (
    <section aria-label="Hướng dẫn cài đặt Pro" className="min-w-0 space-y-3 text-left [overflow-wrap:anywhere]">
      <h4 className="text-sm font-bold text-zinc-900 dark:text-white">Hướng dẫn cài đặt Locket Gold Pro trên iPhone</h4>
      <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
        {status === 'completed' ? 'Admin đã xác nhận bàn giao. Kiểm tra link trong Zalo/Facebook bạn đã đăng ký.' : 'Đơn đã thanh toán, đang chờ admin cấp link. Chỉ bắt đầu cài đặt sau khi nhận được link từ admin.'}
        {' '}Hoàn tất đơn trên web chưa thay thế bước cài đặt trên máy của bạn.
      </p>
      <ol className="space-y-3">
        {steps.map((step, index) => (
          <li key={step.title} className="flex min-w-0 gap-3 rounded-2xl border border-amber-200 bg-white p-3 dark:border-amber-900/60 dark:bg-zinc-950/50 sm:p-4">
            <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-sm font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">{index + 1}</span>
            <div className="min-w-0 space-y-2">
              <h5 className="text-xs font-bold text-zinc-900 dark:text-white">{step.title}</h5>
              <p className="rounded-lg bg-amber-50 p-2 text-[11px] font-semibold leading-relaxed text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{step.path}</p>
              <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">{step.description}</p>
              <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">{step.note}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">Chưa nhận được link hoặc cài xong chưa thấy Gold? Liên hệ admin qua Zalo/Facebook kèm mã đơn; bạn không cần thanh toán lại.</p>
    </section>
  );
};
