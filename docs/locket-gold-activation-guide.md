# Hướng dẫn kích hoạt Locket Gold thường

Triển khai trên source/local ngày 08/12/2026 theo `locket-gold-activation-guide-plan.md`.

## Khách sử dụng

1. Chọn gói Gold thường, xem lại và xác nhận Coin hoặc VietQR như hiện tại.
2. Sau khi đơn giao mã, chi tiết đơn hiện **Mã đã sẵn sàng · Kích hoạt Locket Gold**. Có thể mở chi tiết ngay sau mua hoặc từ lịch sử đơn chung.
3. Bấm **Kích hoạt Locket Gold** để mở tab dichvuchat đúng mục Locket, điền sẵn mã của đơn đang xem. URL được dựng từ domain cố định và mã đã encode, không dùng URL tùy ý do nhà cung cấp gửi về.
4. Nếu cần trợ giúp, bấm **Xem hướng dẫn**: ba bước **Nhập key → Tài khoản → Xác nhận**. Có minh họa vị trí ô key, ảnh hồ sơ khoanh username/link và nút sao chép, giải thích kiểm tra tài khoản và theo dõi kết quả tại trang kích hoạt.
5. iPhone làm tiếp phần DNS/chứng nhận theo chỉ dẫn tại trang kích hoạt sau khi trang báo thành công. Website không tự gán profile DNS khác khi chưa đối chiếu.

Hình trang đích là minh họa có nhãn rõ, không phải ảnh trạng thái thật của đơn. Không có mã khách trong tài nguyên ảnh. Ảnh hồ sơ Huy Dev dùng chung với hướng dẫn Pro, có nhắc dùng thông tin của chính khách.

## Khi cần lấy mã thủ công

Mở phần **Mã và cách mở thủ công** dưới thẻ. Mã còn chọn được để sao chép nếu clipboard bị từ chối; liên kết mở trang thủ công luôn có sẵn. Nếu mã chưa điền tự động, chọn mục Locket Gold ở trang đích và dán mã của chính đơn đó.

Nút chính là liên kết trực tiếp do khách bấm; website không suy luận popup bị chặn chỉ vì `window.open` với noopener trả null. Thông báo sau thao tác chỉ nói khách đã chọn mở trang, không tuyên bố Gold đã kích hoạt.

## Hướng dẫn và trạng thái

- Tinh linh làm sáng cụm **Kích hoạt / Xem hướng dẫn** trên web Huy Dev. Hộp ảnh đăng ký lớp overlay nên tinh linh tạm ẩn, trở lại sau khi đóng.
- Bước sau giao mã dùng nội dung Locket riêng. Netflix tiếp tục hành vi sao chép và mở trang của Netflix; Pro tiếp tục nhập username/link, liên hệ và thanh toán thủ công.
- **Đã xem hướng dẫn** chỉ lưu tiến độ đọc trên thiết bị theo `order.id:order_code`: `{version,step,viewedVersion}`. Không lưu key hay tài khoản và không gọi API đổi trạng thái đơn.
- Đơn chưa giao, thiếu mã, đang xử lý, bị hủy hoặc hoàn tiền không hiện thao tác kích hoạt. Trạng thái thương mại completed hiển thị **Đã giao mã** cho Gold thường.
- Đổi đơn làm mới trạng thái mở hướng dẫn/sao chép; polling cùng đơn không làm mất bước đang xem. Kết quả clipboard của đơn cũ không được gán vào đơn mới.
- Hướng dẫn không điều khiển DOM ở dichvuchat và không tự thực hiện kích hoạt. Thời gian 30–60 giây là thông tin ước lượng từ trang đích, không phải cam kết hoặc đếm ngược. Cách tính hạn được nhắc là bắt đầu từ ngày kích hoạt, không cộng dồn ngày còn lại.

## Khả năng sử dụng

Hộp hướng dẫn có phần nội dung cuộn riêng, header/footer cố định, nút đóng 44px; hỗ trợ Tab/Shift+Tab, phím mũi tên/Home/End ở các bước và Escape. Nút mở hướng dẫn đặt tiêu điểm rõ cả trên Safari. Khi đóng hộp con, tiêu điểm trở lại đúng nút mở trong chi tiết đơn; đóng chi tiết mới quay về nơi mở chi tiết. Các nút trong mục thu gọn không tham gia vòng Tab trước khi mở.

Các thành phần: `KeyDeliveryActions.tsx`, `features/locketActivationGuide/`, `components/common/LocketProfileHelp.*`. `useFocusTrap` tách vòng đời mở/đóng khỏi trạng thái topmost để hỗ trợ hộp hướng dẫn lồng trong chi tiết đơn.

## Kiểm tra

```powershell
cd frontend
npm.cmd test -- --reporter=dot
npm.cmd run build
```

Browser có chặn API bằng dữ liệu giả và thay trang kích hoạt bằng phản hồi giả, không gửi mua/kích hoạt thật:

```powershell
node scripts/gold_activation_guide_check.cjs
$env:SEASONAL_TEST_THEME='christmas'
node scripts/new_modules_responsive_check.cjs
```

Phạm vi: Chromium/WebKit, điện thoại/máy tính/màn hình ngang, sáng/tối, ba bước ảnh, hướng dẫn đang hoạt động, focus lồng, clipboard lỗi, đơn chưa giao, điều hướng đúng mã và tiến độ chỉ đọc. Kiểm tra tự động không thay thế mọi thiết bị vật lý. Chưa triển khai hosting production.

Kết quả xác minh local ngày 08/12/2026: 361/361 frontend tests đạt; production build thành công. Bộ hướng dẫn đạt 36 trường hợp giao diện và 12 lượt mở trang giả lập, không có lỗi; bộ responsive các module đạt 108 trường hợp. Rà soát cuối không phát hiện lỗi P1/P2. Build còn cảnh báo kích thước chunk trên 500 kB.

Ảnh và báo cáo hướng dẫn: `C:/Users/Admin/AppData/Local/Temp/gold-activation-guide-ejpkcE`. Báo cáo responsive: `C:/Users/Admin/AppData/Local/Temp/locket-new-responsive-kvM0oD`. Báo cáo tests: `C:/Users/Admin/AppData/Local/Temp/gold-guide-final-vitest.json`. Các lượt kiểm tra dùng dữ liệu giả, không mua hay kích hoạt thật.
