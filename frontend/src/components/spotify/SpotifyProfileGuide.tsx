import React from 'react';
import { ExternalLink } from 'lucide-react';
import guideUrl from '../../assets/spotify/spotify-profile-guide.png';

const steps = [
  { title: 'Xem hồ sơ', text: 'Mở Spotify, nhấn ảnh đại diện ở góc trên bên trái rồi chọn Xem hồ sơ.' },
  { title: 'Nhấn biểu tượng chia sẻ', text: 'Trong trang hồ sơ, nhấn nút chia sẻ cạnh nút Chỉnh sửa (hình ô vuông có mũi tên hướng lên).' },
  { title: 'Sao chép đường liên kết', text: 'Chọn Sao chép đường liên kết, quay lại website và dán vào ô liên kết hồ sơ ở trên.' },
];

export const SpotifyProfileGuide: React.FC = () => (
  <section aria-labelledby="spotify-guide-title" className="overflow-hidden rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 id="spotify-guide-title" className="text-sm font-bold text-zinc-900 dark:text-white">Cách lấy liên kết hồ sơ Spotify</h4>
      <a href={guideUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400">
        Phóng to hướng dẫn <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
      </a>
    </div>
    <ol className="mt-3 grid gap-4 sm:grid-cols-3">
      {steps.map((step, index) => <li key={step.title} className="flex gap-2.5">
        <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">{index + 1}</span>
        <div><p className="text-xs font-bold text-zinc-900 dark:text-white">{step.title}</p><p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">{step.text}</p></div>
      </li>)}
    </ol>
    <a href={guideUrl} target="_blank" rel="noopener noreferrer" aria-label="Phóng to ảnh hướng dẫn lấy liên kết Spotify" className="mt-4 block overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950 focus-visible:outline-2 focus-visible:outline-emerald-500 dark:border-zinc-800">
      <img src={guideUrl} alt="Ba ảnh Spotify đã đánh dấu vị trí Xem hồ sơ, nút chia sẻ và Sao chép đường liên kết" className="h-auto w-full" loading="lazy" />
    </a>
    <p className="mt-3 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">Dán nguyên liên kết được sao chép, kể cả phần sau dấu ?. Chỉ dùng liên kết hồ sơ cá nhân; không dùng link bài hát, album hoặc playlist.</p>
  </section>
);
