# Yêu cầu khung Locket

Khách đã đăng nhập mở `/dashboard?tab=frames`, chọn khung, nhập username hoặc link Locket và xác nhận. Mọi tài khoản đăng nhập đều gửi được; tính năng này không thu tiền. Admin nhận ảnh PNG và thông tin qua bot Telegram hiện có, mở `/admin?tab=frame-requests` để xử lý thủ công.

Trạng thái: chờ xử lý → đang xử lý → hoàn thành; admin có thể từ chối yêu cầu chưa hoàn thành với lý do 5–500 ký tự. Khách thấy lịch sử của mình và lý do từ chối; ghi chú xử lý khác chỉ dành cho admin. Một tài khoản Locket chỉ có một yêu cầu đang chờ/đang xử lý trên toàn hệ thống. Giới hạn 3 yêu cầu/10 phút/tài khoản web, 20/10 phút/IP. Gửi lại cùng mã idempotency trả về yêu cầu đã tạo.

## Dữ liệu và cấu hình

53 khung Widget mặc định được đóng gói cùng code tại `backend/locket/frames/assets/`, với metadata tại `backend/locket/frames/seed_catalog.json`. Khi backend khởi động và bảng danh mục rỗng, ứng dụng kiểm tra PNG/SHA-256 rồi tự nạp đủ bộ mặc định, không tải Internet hoặc ghi vào thư mục source. Deploy bằng Git vì vậy có sẵn danh mục và ảnh, kể cả khi `storage/` rỗng hoặc source chỉ đọc. Danh mục đã có dữ liệu, kể cả đã ẩn toàn bộ khung, được giữ nguyên.

Ảnh trong thư mục runtime được ưu tiên; nếu không có, API và Telegram cùng dùng ảnh đóng gói đúng checksum. Ảnh bổ sung/ảnh lịch sử ngoài bộ mặc định vẫn cần lưu bền vững và sao lưu riêng. Yêu cầu giữ snapshot ảnh/tên tại lúc tạo, nên không xóa ảnh cũ khi cập nhật danh mục.

- `LOCKET_FRAMES_ROOT`: thư mục PNG bền vững, dùng cùng giá trị khi chạy importer và backend.
- `TELEGRAM_NOTIFICATIONS_ENABLED=1`, `TELEGRAM_NOTIFY_FRAME_REQUESTS=1`, `FRAME_NOTIFICATION_WORKER_ENABLED=1`: bật gửi qua bot/chat đã cấu hình bằng biến server `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.
- `TELEGRAM_FRAME_ADMIN_URL`: URL HTTPS tùy chọn; mặc định dùng domain từ `TELEGRAM_ADMIN_ORDERS_URL`, đổi sang tab yêu cầu khung.

Worker lưu hàng đợi trong SQLite và chạy lại sau restart. Thiếu cấu hình/tắt gửi sẽ giữ sự kiện chờ. Lỗi Telegram 429 được lùi thời gian thử; kết quả gửi không xác định cần admin kiểm tra Telegram rồi xác nhận gửi lại. Trạng thái xử lý khung độc lập với trạng thái thông báo. Không có thao tác áp dụng khung tự động vào Locket.

## Cập nhật bộ mặc định trên máy chủ

Pull/deploy bản code mới rồi restart backend. Nếu danh mục đang rỗng như lần deploy đầu, backend tự nạp 53 khung. Không cần thêm biến `.env` hoặc chạy importer để dùng bộ mặc định. Kiểm tra `GET /api/frames` có 53 mục và các URL ảnh trả về 200. Giữ nguyên dữ liệu khách, đơn hàng và cấu hình Telegram hiện có.

## Nhập hoặc cập nhật danh mục ngoài bộ đóng gói

Chạy từ thư mục gốc repo với virtualenv đã cài `backend/requirements.txt`. Sao lưu SQLite bằng online backup và sao lưu thư mục PNG trước khi cập nhật. Thiết lập `LOCKET_FRAMES_ROOT` trong môi trường của **cả service và lệnh import**; script không tự đọc `.env`.

Ví dụ Linux (thay đường dẫn DB bằng DB thực của service):

```bash
export LOCKET_FRAMES_ROOT=/var/lib/locket/frames
mkdir -p "$LOCKET_FRAMES_ROOT"
.venv/bin/python scripts/import_locket_frames.py
.venv/bin/python scripts/import_locket_frames.py --apply --database /var/lib/locket/locket.db
```

Chạy bằng user sở hữu DB và thư mục ảnh. Import chỉ chấp nhận DB đã tồn tại, mặc định phải đúng 53 khung; nếu nguồn thay đổi, xem lại trước khi đổi `--expected-count`. Import lại cập nhật metadata, giữ trạng thái ẩn của khung và ảnh lịch sử. Nếu cập nhật manifest để phát hành bộ mặc định mới, phải đóng gói các PNG tương ứng và chạy `test_frame_bootstrap.py` trước khi commit; không phát hành manifest tham chiếu ảnh chưa được đóng gói.

Local đã nhập vào `backend/locket.dev.db`, PNG tại `backend/storage/locket-frames`. Sau khi đăng nhập, truy cập `http://localhost:3000/dashboard?tab=frames`; không cần bật thêm trong admin.

## Kiểm chứng

Backend: `python -m pytest backend/tests/test_frame_bootstrap.py backend/tests/test_frame_catalog.py backend/tests/test_frame_requests.py backend/tests/test_frame_notifications.py backend/tests/test_frame_importer.py -q`.

Frontend: `npm --prefix frontend test`, `npm --prefix frontend run build`. Browser regression `node scripts/frame_requests_check.cjs` dùng Playwright qua `PLAYWRIGHT_MODULE`, chặn mọi API ghi bằng dữ liệu giả; không tạo yêu cầu hoặc gửi Telegram thật.

Chọn engine bằng `FRAME_BROWSER=chromium` (mặc định) hoặc `FRAME_BROWSER=webkit`; `PLAYWRIGHT_EXECUTABLE` tùy chọn khi dùng Chromium có sẵn. Đã kiểm tra hai engine trên bốn viewport 320×568, 568×320, 390×844, 1536×960, ở giao diện sáng/tối.
