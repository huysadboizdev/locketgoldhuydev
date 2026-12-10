# Thông báo đơn hàng cũ

Tính năng hiển thị lại các đơn thật đã hoàn tất trên trang chủ trước đăng nhập và dashboard sau đăng nhập. Thứ tự chọn đơn và khoảng nghỉ được random mỗi lượt; tên khách, gói và ngày tạo đơn luôn thuộc cùng một bản ghi lịch sử.

## Bật và điều chỉnh

Vào **Admin → Hệ thống → Thông báo đơn hàng cũ**:

1. Chọn đối tượng **Trước và sau đăng nhập** hoặc chỉ guest/khách đã đăng nhập.
2. Chọn nhóm Locket Gold, Pro 4 in 1, Netflix và khoảng lịch sử toàn bộ/7/30/90 ngày.
3. Chọn **Bình thường** (nghỉ random 20–45 giây) hoặc **Liên tục** (nghỉ random 2–5 giây). Có thể nhập khoảng nghỉ khác.
4. Chọn **Xem thử** để xem một đơn thật phù hợp với bản đang nhập. Xem thử không lưu cấu hình hoặc tạo đơn.
5. Bật **Bật thông báo** và chọn **Lưu cấu hình**.

Mặc định tính năng tắt, chờ lần đầu 8–15 giây, hiện thẻ 6 giây và không lặp cùng đơn trong 600 giây. Trang đăng nhập/đăng ký mặc định không hiện; có công tắc riêng. Trang admin luôn không phát thẻ tự động.

Config được lưu tại `site_settings.key='order_activity'`; không cần biến môi trường, migration bảng nghiệp vụ, worker hoặc cron mới. Không thay SQLite/env của production bằng bản local. Triển khai backend và bản build frontend theo quy trình VPS hiện có.

Client làm mới config/feed mỗi 60 giây khi tab đang hiển thị và có mạng. Vì vậy lệnh bật/tắt ở admin có hiệu lực trên khách đang xem sau lần làm mới tiếp theo. Khi bảo trì hoặc backend lỗi, thẻ được tạm ẩn. Trong trường hợp có nhiều admin chỉnh cùng lúc, server trả lỗi revision; bản đang nhập được giữ, **Tải cấu hình đã lưu** chủ động thay bản đang nhập bằng bản mới nhất.

## Dữ liệu hiển thị

- Nguồn `activation_orders`: chỉ `completed`, `service_type_snapshot='locket'`; Pro dùng provider snapshot `manual_locket_pro`.
- Nguồn `netflix_orders`: chỉ `completed`, sản phẩm Locket/Netflix. Trạng thái này biểu thị đã giao key, nên thẻ ghi **đã nhận key**.
- Chỉ chọn chủ đơn website đang hoạt động, role user. Username được che trên server, không hiển thị tài khoản Locket nhận dịch vụ hay thông tin liên hệ.
- Tên/thời hạn đọc từ snapshot lịch sử; đổi tên, tắt bán hay xóa gói hiện tại không đổi nội dung đơn cũ.
- Thẻ hiện **Đơn ngày DD/MM/YYYY** từ ngày tạo đơn, theo giờ Việt Nam. Thời gian xuất hiện thẻ được random; ngày mua không bị thay đổi.
- Đơn dùng thử miễn phí được mô tả rõ là dùng thử miễn phí.
- CTA **Xem dịch vụ** dẫn về danh mục chung, không mở chi tiết đơn của khách khác. Guest được đưa qua login với returnTo nội bộ.

Feed chỉ trả các trường hiển thị đã chọn và mã HMAC để chống lặp; không trả ID/mã đơn DB, email, key đã giao, ciphertext, contact, QR hoặc thông tin ngân hàng. Lấy feed chỉ đọc lịch sử, không cập nhật đơn, ví Coin, doanh thu, tồn kho, trial và không gửi Telegram hay gọi API nhà cung cấp.

Pool được giới hạn 24 mẫu từ tối đa 500 đơn hoàn tất mới nhất phù hợp. Cache server tối đa 30 giây. Khi một đơn/user mất điều kiện, bản ghi được loại sau lần refresh/cache kế tiếp; client không phát pool quá 120 giây. DB không có đơn phù hợp thì không hiển thị thẻ; không dựng đơn thay thế.

## Hiển thị và tạm dừng

Desktop: góc dưới trái. Mobile dashboard: trên thanh điều hướng dưới và safe area. Tôn trọng dark mode và giảm chuyển động.

Thẻ tự nhường khi đang có toast đăng nhập/thanh toán/lỗi, popup/modal, hướng dẫn tương tác, input đang focus, checkout/review/QR hoặc giao dịch chưa rõ kết quả. Tab ẩn/mất mạng thì dừng; quay lại không phát dồn những thẻ đã lỡ. Hover/focus trong thẻ giữ thời gian hiện còn lại.

Nút đóng kết thúc thẻ và bắt đầu khoảng nghỉ tiếp theo. **Tạm ẩn trong 2 giờ** lưu lựa chọn ở browser. Lịch và cooldown lưu sessionStorage để chuyển guest → login hoặc reload không tạo chuỗi mới; storage bị chặn thì vẫn dùng bộ nhớ của phiên trang.

## API

| Endpoint | Quyền |
| --- | --- |
| `GET /api/activity-notifications` | Public, DTO lịch sử đã che tên |
| `GET /api/admin/activity-notifications` | Admin Bearer |
| `PUT /api/admin/activity-notifications` | Admin Bearer + CSRF, revision và audit |
| `POST /api/admin/activity-notifications/preview` | Admin Bearer + CSRF, xem draft không lưu |

## Xác minh

Từ frontend:

```powershell
npm.cmd test -- src/tests/OrderActivityScheduler.test.ts src/tests/OrderActivityPlayback.test.tsx src/tests/OrderActivityNotifications.test.tsx src/tests/AdminOrderActivity.test.tsx src/tests/OrderActivityApi.test.ts
npm.cmd run build
```

Từ backend, dùng Python của virtual environment:

```powershell
$env:PYTHON_DOTENV_DISABLED = '1'
$activityTestTemp = Join-Path 'C:\Users\Admin\AppData\Local\Temp\opencode' ('activity-verify-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $activityTestTemp | Out-Null
$env:PYTEST_DEBUG_TEMPROOT = $activityTestTemp
..\.venv\Scripts\python.exe -m pytest tests/test_order_activity.py -q --tb=short
..\.venv\Scripts\python.exe -m pytest tests/test_order_activity_api.py -q --tb=short
..\.venv\Scripts\python.exe run_tests_isolated.py
```

Browser regression dùng `scripts/order_activity_responsive_check.cjs`; đặt `PLAYWRIGHT_MODULE` nếu Playwright nằm ngoài dependency project, `ACTIVITY_PREVIEW_URL` tới Vite preview và tùy chọn `ACTIVITY_ARTIFACT_ROOT` để lưu ảnh/kết quả. Script chặn toàn bộ API và request ra ngoài, dùng fixture, kiểm tra Chromium/WebKit ở 320/390/768/1536px và ngang 812×375, sáng/tối và reduced motion. Không cần credential hoặc DB thật.

## Kết quả kiểm tra workspace ngày 10/12/2026

- Toàn bộ 51 module backend đạt khi chạy mỗi module trong tiến trình riêng; hai module mới có 75 và 27 test.
- Frontend: toàn bộ 565 test đạt; TypeScript/Vite production build đạt, còn cảnh báo dung lượng chunk chính.
- Browser: 44 trường hợp đạt trên Chromium/WebKit, gồm 40 trường hợp guest/customer ở các kích thước và theme, bốn trường hợp xem thử/lưu form admin; không có lỗi JavaScript hoặc request tạo giao dịch thật.
- Đã sửa lỗi thẻ thông báo không tự ẩn khi admin đổi revision trong lúc thẻ cũ được hover/focus; kiểm thử tái hiện thất bại trước sửa và đạt sau sửa. Ba kiểm thử Pro cũ đã được cập nhật theo thông báo admin gửi link DNS và hướng dẫn cài đặt hiện tại.
- Kiểm tra dùng DB tạm và API giả lập. Cấu hình thực vẫn tắt mặc định; chưa bật trên DB vận hành hoặc deploy lên VPS.
