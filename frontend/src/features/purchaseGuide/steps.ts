import type {GuideJourney, GuideProgress, GuideTarget} from './model';

export interface GuideStep {title: string; body: string; anchor: string; mode?: 'choice' | 'action' | 'info'}
export function guideDestination(journey: GuideJourney, product = 'locket'): string {
  return journey === 'activation' ? '/dashboard?tab=wizard&service=pro' : `/dashboard?tab=${product}`;
}
export const guideSteps: Record<GuideJourney, GuideStep[]> = {
  activation: [
    {title: 'Chọn gói Locket Pro phù hợp', body: 'Bạn tự do xem và chọn gói Pro trong module này. Mở chi tiết để kiểm tra quyền lợi và thời hạn trước khi chọn.', anchor: 'activation.plan', mode: 'choice'},
    {title: 'Nhập tài khoản nhận Pro', body: 'Dán link Locket hoặc nhập username của tài khoản cần xử lý. Chưa biết lấy ở đâu? Mở hướng dẫn có ảnh ngay dưới ô nhập.', anchor: 'activation.username'},
    {title: 'Để lại cách liên hệ', body: 'Với gói hỗ trợ thủ công, hãy nhập Zalo hoặc Facebook để admin liên hệ đúng người.', anchor: 'activation.contact'},
    {title: 'Chọn cách thanh toán', body: 'Chọn Coin trong ví hoặc VietQR. Bạn có thể áp dụng coupon nếu gói hỗ trợ. Hệ thống sẽ cho bạn xem lại trước khi gửi.', anchor: 'activation.payment'},
    {title: 'Theo dõi đơn đã gửi', body: 'Tạo QR chưa có nghĩa là đã thanh toán. Sau khi nhận tiền, đơn Pro chờ admin xử lý; bạn xem tiến độ trong Đơn của tôi.', anchor: 'activation.result'},
    {title: 'Dịch vụ đã hoàn tất', body: 'Kiểm tra kết quả bàn giao trong chi tiết đơn. Bạn luôn có thể mở lại hướng dẫn hoặc liên hệ hỗ trợ.', anchor: 'activation.result'},
  ],
  keyshop: [
    {title: 'Chọn gói và thời hạn', body: 'Bạn tự do xem và chọn gói ngay trong module này. Kiểm tra tên, quyền lợi, thời hạn và giá, rồi chọn Coin hoặc VietQR trên gói muốn mua.', anchor: 'keyshop.products', mode: 'choice'},
    {title: 'Kiểm tra trước khi mua', body: 'Chọn Coin hoặc VietQR để xem bản kiểm tra gói. Chỉ bấm xác nhận khi tên gói, thời hạn và số tiền đều đúng.', anchor: 'keyshop.products'},
    {title: 'Theo dõi thanh toán và bàn giao', body: 'VietQR cần được hệ thống xác nhận đã nhận tiền. Hãy theo dõi đúng đơn đang chờ để nhận mã và hướng dẫn kích hoạt sau khi bàn giao.', anchor: 'keyshop.result'},
    {title: 'Tiếp tục kích hoạt dịch vụ', body: 'Mở chi tiết đơn để nâng cấp Locket Gold hoặc sử dụng Netflix theo hướng dẫn. Nhận mã chưa có nghĩa là tài khoản đã được nâng cấp; hãy hoàn tất các bước kích hoạt.', anchor: 'keyshop.result'},
  ],
};
const actionSteps: Record<GuideTarget, GuideStep> = {
  'keyshop.locket-activate': {title:'Tiếp tục kích hoạt Locket Gold',body:'Mã đã được giao. Nhấn Kích hoạt Locket Gold để mở dichvuchat với mã điền sẵn, hoặc Xem hướng dẫn để xem ảnh chỉ từng bước. Nhập đúng tài khoản và làm tiếp tại trang kích hoạt.',anchor:'keyshop.locket-activate',mode:'action'},
  'activation.platform': {title: 'Chọn thiết bị của bạn', body: 'Nhấn iPhone / iPad hoặc Android trong vùng sáng để tiếp tục với đúng thiết bị.', anchor: 'activation.platform', mode: 'action'},
  'activation.username': {title: 'Nhập tài khoản nhận Pro', body: 'Nhập username hoặc dán link Locket trong vùng sáng rồi nhấn Tiếp tục nhập liên hệ. Chưa biết lấy thông tin? Mở hướng dẫn có ảnh ngay dưới ô nhập.', anchor: 'activation.username', mode: 'action'},
  'activation.recipient': {title: 'Xác nhận đúng tài khoản', body: 'Kiểm tra hồ sơ vừa tra cứu. Nếu đúng tài khoản của bạn, nhấn nút Tiếp tục đang sáng.', anchor: 'activation.recipient', mode: 'action'},
  'activation.contact': {title: 'Nhập thông tin liên hệ', body: 'Nhập số Zalo hoặc link Facebook trong vùng sáng, rồi nhấn Tiếp tục thanh toán. Nếu có lỗi, sửa thông tin ngay tại đây.', anchor: 'activation.contact', mode: 'action'},
  'activation.payment-method': {title: 'Chọn cách thanh toán', body: 'Nhấn Coin hoặc VietQR trong vùng sáng. Chọn phương thức chưa trừ tiền hay tạo đơn.', anchor: 'activation.payment-method', mode: 'action'},
  'activation.payment-review': {title: 'Mở bản kiểm tra gói', body: 'Xem lại tổng tiền rồi nhấn nút đang sáng để mở bản kiểm tra. Bạn còn một bước xác nhận trước khi thanh toán.', anchor: 'activation.payment-review', mode: 'action'},
};
export function currentGuideStep(journey: GuideJourney, progress: GuideProgress | null): GuideStep {
  if (progress?.source === journey && progress.target) return actionSteps[progress.target];
  if (journey === 'keyshop' && progress?.product === 'locket' && progressStep(journey,progress) === 3) return {
    title:'Mở hướng dẫn kích hoạt Gold',body:'Mở chi tiết đơn để thấy nút Kích hoạt Locket Gold và Xem hướng dẫn. Trang dichvuchat sẽ mở ở tab mới; nhận mã là bước bàn giao, bạn còn cần nhập tài khoản và xác nhận kích hoạt.',anchor:'keyshop.result',mode:'info',
  };
  return guideSteps[journey][progressStep(journey, progress)];
}
export function progressStep(journey: GuideJourney, progress: GuideProgress | null): number {
  if (!progress || progress.source !== journey) return 0;
  if (progress.orderStatus === 'completed') return journey === 'activation' ? 5 : 3;
  if (progress.uncertain || progress.pendingPayment || ['waiting', 'completed'].includes(progress.stage)) return journey === 'activation' ? 4 : 2;
  if (journey === 'keyshop') return progress.stage === 'review' ? 1 : 0;
  return ({plan: 0, platform: 0, username: 1, contact: 2, payment: 3, review: 3, waiting: 4, completed: 4})[progress.stage];
}
export const guideFaq = [
  ['Nâng cấp Locket Gold có cần iCloud không?', 'Không. Bạn không cần cung cấp tài khoản, mật khẩu iCloud (Apple ID) hay mã xác minh Apple để nâng cấp Locket Gold. Bạn giữ nguyên iCloud cá nhân trên thiết bị, không cần đăng xuất hoặc đăng nhập iCloud khác. Chỉ cần làm theo hướng dẫn nâng cấp của gói đã chọn.'],
  ['Locket Gold khác Locket Pro như thế nào?', 'Gói Locket Gold dùng để nâng cấp tài khoản theo hướng dẫn kích hoạt trong chi tiết đơn. Pro 4 in 1 được admin xử lý theo username hoặc link Locket bạn cung cấp, cùng thông tin liên hệ. Hãy xem quyền lợi và thời hạn của từng gói trước khi chọn.'],
  ['Nên dùng Coin hay VietQR?', 'Coin dùng số dư ví và được trừ sau khi bạn xác nhận mua. VietQR tạo mã chuyển khoản sau xác nhận; server cần xác nhận tiền thực nhận trước khi xử lý đơn. 1 Coin tương ứng 1.000 đ.'],
  ['Tôi cần nhập thông tin gì?', 'Với Pro 4 in 1, nhập username hoặc dán link Locket của bạn rồi để lại Zalo hoặc Facebook. Có ảnh hướng dẫn cách lấy link ngay dưới ô nhập. Với Locket Gold, chọn gói rồi xem hướng dẫn nâng cấp trong tài khoản web sau thanh toán.'],
  ['Tôi đã chuyển khoản nhưng chưa nhận được?', 'Mở Đơn của tôi và kiểm tra đúng mã đơn, số tiền, nội dung chuyển khoản và trạng thái. Nếu đang chờ xác nhận hoặc đối soát, hãy theo dõi đơn đó và liên hệ hỗ trợ kèm mã đơn.'],
  ['Tôi nâng cấp Locket Gold sau thanh toán thế nào?', 'Mở chi tiết đơn trong Đơn của tôi. Khi mã đã sẵn sàng, nhấn Kích hoạt Locket Gold để mở dichvuchat với mã điền sẵn, nhập đúng tài khoản rồi làm tiếp. Nút Xem hướng dẫn có ảnh từng bước và cách lấy username/link. Sau khi trang báo thành công, iPhone làm tiếp hướng dẫn DNS tại đó.'],
  ['Tôi xem lại đơn đã mua ở đâu?', 'Vào Đơn của tôi trong dashboard. Lịch sử có các gói Locket Gold, Locket Pro và Netflix; lọc theo Locket hoặc Netflix để tìm đúng đơn.'],
];
