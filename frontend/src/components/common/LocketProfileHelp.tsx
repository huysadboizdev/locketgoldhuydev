import { useId } from 'react';
import profileImage from '../../assets/showcase/photo_2026-09-07_09-44-18.jpg';
import './LocketProfileHelp.css';

export function LocketProfileHelp() {
  const mask = `profile-help-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return <div className="pro-recipient-help">
    <div className="pro-recipient-help-image">
      <img src={profileImage} width="1178" height="2560" alt="Hồ sơ Locket minh họa: dòng link và nút sao chép liên kết được khoanh vàng" />
      <svg viewBox="0 0 1178 1040" className="pro-recipient-help-highlight" aria-hidden="true">
        <defs><mask id={mask}><rect width="1178" height="1040" fill="white" /><rect x="324" y="660" width="518" height="86" rx="20" fill="black" /><rect x="454" y="775" width="275" height="236" rx="32" fill="black" /></mask></defs>
        <rect width="1178" height="1040" fill="#08060a" fillOpacity=".55" mask={`url(#${mask})`} />
        <rect x="324" y="660" width="518" height="86" rx="20" fill="none" stroke="#ffca38" strokeWidth="8" />
        <rect x="454" y="775" width="275" height="236" rx="32" fill="none" stroke="#ffca38" strokeWidth="8" />
        <g fill="#ffca38"><circle cx="315" cy="660" r="31" /><circle cx="445" cy="775" r="31" /></g>
        <g fill="#35230a" textAnchor="middle" fontSize="35" fontWeight="800" fontFamily="Arial,sans-serif"><text x="315" y="673">1</text><text x="445" y="788">2</text></g>
      </svg>
    </div>
    <div className="pro-recipient-help-copy">
      <h4>Lấy thông tin trong hồ sơ Locket</h4>
      <ol>
        <li><b>1</b><span>Mở Locket → hồ sơ của bạn. Username nằm sau dấu <strong>/</strong> trong dòng link dưới tên.</span></li>
        <li><b>2</b><span>Hoặc chạm <strong>Sao chép liên kết</strong>, quay lại website và dán vào ô nhập.</span></li>
      </ol>
      <p>Ảnh chỉ là ví dụ. Hãy nhập username hoặc link của chính bạn, không nhập thông tin mẫu trong ảnh.</p>
    </div>
  </div>;
}
