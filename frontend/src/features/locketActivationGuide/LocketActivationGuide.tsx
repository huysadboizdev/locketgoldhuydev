import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, ExternalLink, KeyRound, ShieldCheck, X } from 'lucide-react';
import { ModalPortal } from '../../components/common/ModalPortal';
import { LocketProfileHelp } from '../../components/common/LocketProfileHelp';
import './guide.css';

interface LocketActivationGuideProps {
  isOpen: boolean;
  onClose: () => void;
  onActivate: () => void;
  orderRef: string;
}

const VERSION = 1;
const steps = ['Nhập key', 'Tài khoản', 'Xác nhận'] as const;
const progressKey = (orderRef: string) => `locket-activation-guide:v1:${orderRef}`;

function readStep(orderRef: string): number {
  try {
    const progress = JSON.parse(localStorage.getItem(progressKey(orderRef)) || 'null');
    return progress?.version === VERSION && Number.isInteger(progress.step) && progress.step >= 0 && progress.step < steps.length
      ? progress.step : 0;
  } catch { return 0; }
}

function KeyIllustration() {
  return <figure className="locket-guide-art">
    <figcaption>Minh họa · vị trí ô key trên trang kích hoạt</figcaption>
    <div className="locket-guide-browser" aria-hidden="true">
      <div className="locket-guide-browser-bar"><i /><i /><i /><span>dichvuchat.com</span></div>
      <div className="locket-guide-browser-content">
        <span className="locket-guide-site-label">Locket Gold</span>
        <div className="locket-guide-mini-steps"><strong>1. Nhập key</strong><span>2. Tài khoản</span><span>3. Xong</span></div>
        <div className="locket-guide-key-card"><KeyRound size={22} /><span>Ô key</span><div>Key của đơn hàng được điền sẵn</div><b>Tiếp tục <ArrowRight size={14} /></b></div>
      </div>
    </div>
  </figure>;
}

function ConfirmationIllustration() {
  return <figure className="locket-guide-art locket-guide-flow">
    <figcaption>Minh họa quy trình · không phải màn hình kết quả</figcaption>
    <div className="locket-guide-flow-items" aria-hidden="true">
      <span><ShieldCheck /><b>Kiểm tra<br />tài khoản</b></span><ArrowRight /><span><Check /><b>Xác nhận<br />tại trang đích</b></span><ArrowRight /><span><ExternalLink /><b>Theo dõi<br />kết quả</b></span>
    </div>
  </figure>;
}

export function LocketActivationGuide({ isOpen, onClose, onActivate, orderRef }: LocketActivationGuideProps) {
  const id = useId();
  const [step, setStep] = useState(() => readStep(orderRef));
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (isOpen) setStep(readStep(orderRef)); }, [isOpen, orderRef]);
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [step]);

  function navigate(index: number) { setStep(index); }
  function tabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === 'ArrowRight' ? (index + 1) % steps.length
      : event.key === 'ArrowLeft' ? (index + steps.length - 1) % steps.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? steps.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    navigate(next);
    tabRefs.current[next]?.focus();
  }
  function acknowledge() {
    try { localStorage.setItem(progressKey(orderRef), JSON.stringify({ version: VERSION, step, viewedVersion: VERSION })); }
    catch { /* Reading remains available when browser storage is blocked or full. */ }
    onClose();
  }

  return <ModalPortal isOpen={isOpen} onClose={onClose} ariaLabelledBy={`${id}-title`} ariaDescribedBy={`${id}-intro`} className="locket-activation-guide !overflow-hidden">
    <header className="locket-guide-header">
      <div><p className="locket-guide-eyebrow">Sau khi nhận mã · 3 bước</p><h3 id={`${id}-title`}>Hướng dẫn kích hoạt Locket Gold</h3></div>
      <button type="button" onClick={onClose} aria-label="Đóng hướng dẫn kích hoạt" className="seasonal-icon-button locket-guide-close"><X size={20} /></button>
    </header>
    <div className="locket-guide-tabs" role="tablist" aria-label="Các bước kích hoạt">
      {steps.map((label, index) => <button key={label} type="button" role="tab" id={`${id}-tab-${index}`} aria-controls={`${id}-panel-${index}`} aria-selected={step === index} tabIndex={step === index ? 0 : -1}
        ref={node => { tabRefs.current[index] = node; }} onClick={() => navigate(index)} onKeyDown={event => tabKeyDown(event, index)}><b>{index + 1}</b><span>{label}</span></button>)}
    </div>
    <div className="locket-guide-body" ref={bodyRef}>
      <p id={`${id}-intro`} className="locket-guide-intro">Hướng dẫn chỉ giúp bạn thao tác. Nhận mã hoặc mở trang chưa có nghĩa tài khoản đã được kích hoạt Gold.</p>
      {steps.map((_, index) => <section key={index} role="tabpanel" id={`${id}-panel-${index}`} aria-labelledby={`${id}-tab-${index}`} hidden={step !== index} tabIndex={0}>
        {index === 0 && <>
          <h4>Mở đúng mục Locket, kiểm tra mã</h4>
          <p>Khi bấm “Mở trang kích hoạt”, một tab dichvuchat mở đúng mục Locket và mã của đơn hàng được điền sẵn. Kiểm tra ô key rồi tiếp tục theo trang đích.</p>
          <KeyIllustration />
          <p className="locket-guide-note">Nếu mã chưa tự điền, quay lại chi tiết đơn → mở phần nhập mã thủ công để sao chép mã của chính đơn đang xem.</p>
        </>}
        {index === 1 && <>
          <h4>Điền tài khoản Locket của chính bạn</h4>
          <p>Lấy username hoặc link từ hồ sơ Locket, rồi nhập theo định dạng được trang kích hoạt hướng dẫn. Kiểm tra kỹ tài khoản trước khi xác nhận.</p>
          <LocketProfileHelp />
        </>}
        {index === 2 && <>
          <h4>Kiểm tra, xác nhận và theo dõi kết quả</h4>
          <p>Đối chiếu tài khoản nhận Gold, xác nhận theo hướng dẫn tại dichvuchat và giữ trang mở trong khi xử lý.</p>
          <ConfirmationIllustration />
          <ul className="locket-guide-notes">
            <li><strong>Khoảng 30–60 giây:</strong> đây là ước lượng từ trang đích; hãy theo dõi trạng thái thực tế tại đó.</li>
            <li><strong>Cách tính hạn:</strong> thời hạn Gold bắt đầu từ ngày kích hoạt, không cộng dồn số ngày Gold đang còn. Cân nhắc thời điểm kích hoạt nếu tài khoản vẫn còn hạn.</li>
            <li><strong>Với iPhone:</strong> sau khi trang báo thành công, làm tiếp phần DNS/chứng nhận theo hướng dẫn ngay tại trang kích hoạt để Gold hiển thị trong ứng dụng.</li>
          </ul>
          <p className="locket-guide-note">Nếu trang đích báo lỗi, kiểm tra lại đơn/mã và liên hệ hỗ trợ kèm mã đơn. Không cần tự mua thêm mã để thử lại.</p>
        </>}
      </section>)}
      <nav className="locket-guide-step-nav" aria-label="Chuyển bước hướng dẫn">
        <button type="button" className="gold-secondary" disabled={step === 0} onClick={() => navigate(step - 1)}><ArrowLeft size={16} />Bước trước</button>
        <span>{step + 1} / {steps.length}</span>
        <button type="button" className="gold-secondary" disabled={step === steps.length - 1} onClick={() => navigate(step + 1)}>Bước tiếp<ArrowRight size={16} /></button>
      </nav>
    </div>
    <footer className="locket-guide-footer">
      <p>“Đã xem” chỉ lưu tiến độ đọc trên thiết bị này, không xác nhận kích hoạt.</p>
      <div><button type="button" className="gold-secondary" onClick={acknowledge}>Đã xem hướng dẫn</button>
        <button type="button" className="gold-primary" onClick={() => { onActivate(); onClose(); }}>Mở trang kích hoạt<ExternalLink size={16} /></button></div>
    </footer>
  </ModalPortal>;
}
