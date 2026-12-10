import {useRef} from 'react';
import {CheckCircle2, Clock3, X} from 'lucide-react';
import type {HistoricalOrderActivity} from './types';

const date = new Intl.DateTimeFormat('vi-VN', {timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric'});

export function ActivityNotificationCard({item, onClose, onSnooze, onView, onInteracting}: {
  item: HistoricalOrderActivity; onClose: () => void; onSnooze?: () => void; onView?: () => void;
  onInteracting?: (active: boolean) => void;
}) {
  const interaction = useRef({hovered: false, focused: false});
  const updateInteraction = (field: 'hovered' | 'focused', active: boolean) => {
    interaction.current[field] = active;
    onInteracting?.(interaction.current.hovered || interaction.current.focused);
  };
  const action = item.action === 'key_delivered' ? 'đã nhận key'
    : item.action === 'free_trial_completed' ? 'đã nhận lượt dùng thử Pro miễn phí' : 'đã hoàn tất gói';
  return <aside className="oa-card" aria-label="Đơn hàng đã hoàn tất" aria-live="off"
    onMouseEnter={() => updateInteraction('hovered', true)} onMouseLeave={() => updateInteraction('hovered', false)}
    onFocusCapture={() => updateInteraction('focused', true)}
    onBlurCapture={event => {if (!event.currentTarget.contains(event.relatedTarget as Node | null)) updateInteraction('focused', false);}}>
    <div className="oa-icon" aria-hidden="true"><CheckCircle2 size={21}/></div>
    <div className="oa-content">
      <p className="oa-eyebrow">Đơn hàng đã hoàn tất</p>
      <p className="oa-description"><strong>@{item.actor_label.replace(/^@+/, '')}</strong> {action}
        {item.action !== 'free_trial_completed' && <> <span>{item.product_name}</span></>}
        {item.duration_label && <> · {item.duration_label}</>}</p>
      <p className="oa-date"><Clock3 size={12} aria-hidden="true"/><span>Đơn ngày {date.format(new Date(item.order_created_at * 1000))}</span></p>
      {(onView || onSnooze) && <div className="oa-actions">
        {onView && <button type="button" onClick={onView}>Xem dịch vụ</button>}
        {onSnooze && <button type="button" onClick={onSnooze}>Tạm ẩn trong 2 giờ</button>}
      </div>}
    </div>
    <button type="button" className="oa-close" onClick={onClose} aria-label="Đóng thông báo đơn hàng"><X size={16} aria-hidden="true"/></button>
  </aside>;
}
