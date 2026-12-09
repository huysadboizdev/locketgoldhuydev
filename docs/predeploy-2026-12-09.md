# Kiểm tra trước triển khai — 09/12/2026

## Phạm vi bản mới

- Danh mục Pro 4 in 1 tách riêng; thẻ gói gọn, đủ app/quyền lợi, tự đổi cột theo vùng chứa.
- Header và popup phù hợp điện thoại, tablet, desktop, màn hình ngang và chữ lớn.
- Từ chối JSON/credential sai kiểu và CSRF không hợp lệ bằng lỗi 400/403 thay vì 500.
- Không thay giá, dữ liệu gói, đơn hàng, `.env`, khóa mã hóa hoặc worker nguồn cũ.

## Kết quả trước push

- 43/43 module backend chạy pytest trong tiến trình riêng: **901 tests đạt**.
- Toàn bộ frontend: **403 tests đạt**, TypeScript/Vite production build đạt.
- Chromium/WebKit: **76 trường hợp responsive đạt** với thao tác cảm ứng giả lập, không lỗi runtime/tràn ngang, nút popup thao tác được.
- Quét 416 file chuẩn bị đưa lên Git: không tìm thấy giá trị secret đang có trong backend `.env`. `.env`, DB, storage và log vẫn bị Git ignore.
- Web hiện tại và `/api/site-settings` trả HTTP 200 trước triển khai.

## Telegram

- Kiểm tra thật bằng API chỉ đọc: `getMe` xác nhận token hợp lệ; `getChat` truy cập được chat private; `getChatMember` xác nhận bot là member. Không ghi token/chat ID vào báo cáo.
- Cấu hình local có bot token/chat ID và bật thông báo; các cờ thông báo paid/delivered và worker keyshop chưa đặt riêng đang dùng mặc định bật. Chưa đọc được `.env` trên VPS bằng phiên này.
- 108 tests Telegram đạt trong 4 module notification/outbox/worker/transport.
- Test xác nhận Pro giữ đúng username/link, nhấn mạnh Admin xử lý; QR chưa trả tiền không phát sự kiện paid; Coin/QR xác nhận không tạo sự kiện trùng; giao key mới tạo delivered; nội dung không chứa key/credential; timeout không tự gửi lại mù; Telegram lỗi không giữ transaction mua hàng.
- Không gửi tin thử vào chat thật, không tạo đơn, trừ Coin, mua key hoặc kích hoạt thật.

## Artifact

- Backend: `C:/Users/Admin/AppData/Local/Temp/locket-prepush-23_8mo_1/results.json`.
- Frontend: `C:/Users/Admin/AppData/Local/Temp/prepush-frontend.json`.
- Responsive: `C:/Users/Admin/AppData/Local/Temp/pro-catalog-l0KAsd/results.json`.

Workflow `.github/workflows/deploy.yml` đang active và tự chạy khi push `main`; workflow gọi `/usr/local/bin/deploy-locket.sh` trên VPS. Bản ghi này là bằng chứng trước push; kết quả triển khai cần xác minh từ GitHub Actions và web sau đó.
