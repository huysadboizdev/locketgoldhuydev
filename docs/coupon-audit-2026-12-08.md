# Kiểm tra mã giảm giá — 08/12/2026

## Phạm vi hiện tại

Mã áp dụng cho luồng mua gói dịch vụ (bảng plans, hiện bán Pro 6 in 1), bằng Coin hoặc VietQR. Cửa hàng key Netflix và Locket Gold sử dụng luồng riêng, chưa có hỗ trợ coupon ở giao diện, review hoặc tạo đơn. Nạp ví không áp dụng coupon. Admin đã có chú thích phạm vi trong form.

## Rà soát bổ sung: gia hạn QR và tiền đến mã cũ

- Đã sửa cả API và hàm gia hạn trong database: luôn kiểm tra lại giới hạn tổng/mỗi khách trong transaction, kể cả lượt đã hết hạn nhưng trạng thái còn `reserved`. Không cho tạo lại QR vượt hạn mức sau khi khách khác đã dùng lượt đó.
- Nếu tiền đến QR tổ tiên sau một hoặc nhiều lần tạo lại mã, giữ biên nhận ở `review_needed` để đối soát; không đánh dấu đã thanh toán mà bỏ sót đơn, không giao trùng và không đổi lượt coupon của QR mới. Áp dụng cả gói Pro thường, tiếp tục bảo vệ dùng thử và giữ luồng cửa hàng key riêng.
- 12 ca hồi quy mới đã thất bại trước sửa và đạt sau sửa, gồm hai đường gia hạn, khách cạnh tranh qua Coin/QR, hai loại giới hạn và QR thay thế chưa/đã thanh toán.
- Xác minh sau sửa: 271 kiểm thử backend trong 11 module chạy riêng và 64 kiểm thử giao diện liên quan đều đạt. Chỉ dùng database tạm cho kiểm thử; đọc cấu hình local không tạo đơn hoặc thanh toán thật.

## Lỗi đã tái hiện và sửa

1. Xóa lịch bắt đầu/kết thúc trên admin gửi null nhưng API giữ giá trị cũ. API giờ phân biệt trường bị bỏ qua (giữ nguyên) và null (xóa lịch); timestamp 0 được giữ đúng. Test API thất bại trước sửa và đạt sau sửa.
2. Ô code khi sửa coupon cho phép thay đổi dù backend giữ mã cũ. Ô này giờ chỉ đọc và nhắc tạo coupon mới nếu muốn mã khác. Các điều kiện, mức giảm và lịch vẫn sửa được.
3. Phản hồi validate chậm của gói A có thể ghi báo giá vào gói B. Mỗi lượt xác thực có số thứ tự; đổi gói, làm lại và unmount vô hiệu hóa phản hồi cũ. Không áp báo giá hoặc lỗi của lần trước vào gói mới. Regression test tái hiện OLDQUOTE trên gói mới trước sửa và đạt sau sửa.

Không đổi giá, dữ liệu coupon/đơn thật hoặc mở rộng coupon sang cửa hàng key.

## Khi admin tạo mã

Vào Admin → Mã giảm giá → Thêm mã mới. Code 2–30 ký tự, gồm chữ/số/gạch ngang/gạch dưới và tự viết hoa. Chọn giảm phần trăm (1–99%) hoặc số tiền cố định chia hết 1.000đ; có thể đặt giảm tối đa, giá đơn tối thiểu, tổng lượt, lượt mỗi khách, thời gian và gói áp dụng. Giờ được nhập theo giờ trên thiết bị. Để trống giới hạn là không giới hạn; bỏ chọn hết gói là toàn bộ gói trong luồng dịch vụ, không gồm cửa hàng key.

Giảm phần trăm được làm tròn xuống từng 1.000đ; ví dụ 10% của gói 5.000đ cho mức giảm 0đ. Giá sau giảm phải còn ít nhất 1.000đ, hệ thống từ chối mã làm đơn xuống thấp hơn mức này. Giá Coin khi dùng mã được tính theo 1 Coin = 1.000đ. Nên chọn điều kiện/giá gói phù hợp trước khi công bố mã.

## Những luồng đã kiểm tra

- Admin: tạo/sửa/bật tắt, phạm vi gói, lịch, giới hạn, thống kê và lịch sử dùng mã.
- Người dùng: chuẩn hóa code, kiểm tra điều kiện, áp/hủy mã, thông báo mã hết hạn và bảo vệ phản hồi cũ.
- Coin: tính giá phía server, giới hạn trong transaction, không trừ tiền trùng khi gửi lại, hoàn đúng số Coin đã trả.
- VietQR: giữ lượt khi tạo QR, ghi nhận khi thanh toán, giải phóng khi hủy/hết hạn/từ chối, gia hạn và xác nhận trễ.
- Xem lại đơn: thay mức giảm hoặc tắt coupon sau preview yêu cầu xác nhận lại điều kiện; kiểm thử Pro gồm Coin/VietQR trong test_checkout_review.py.

## Bằng chứng local

- Frontend: 371 tests đạt; production build thành công, còn cảnh báo chunk >500 kB.
- Module coupon/popup backend: 18 tests đạt trên SQLite tạm, gồm regression xóa lịch.
- Toàn bộ 41 module backend đạt khi chạy riêng tiến trình, gồm 68 tests checkout review và các luồng Coin/VietQR/Pro. Backend local đã được khởi động lại để nạp API sửa lịch, health check thành công.
- Browser: 4 nhóm kiểm tra admin/user trên Chromium desktop và WebKit 390px đạt, không lỗi runtime. Mọi API ghi dữ liệu được giả lập; không tạo coupon hay thanh toán thật. Ảnh/kết quả: `C:/Users/Admin/AppData/Local/Temp/coupon-audit-NgMVMc`.
- Test frontend: `C:/Users/Admin/AppData/Local/Temp/coupon-audit-final.json`.

Lệnh chạy lại: `npm.cmd test -- --reporter=json` và `npm.cmd run build` trong frontend; `../.venv/Scripts/python.exe -u run_tests_isolated.py` trong backend với `PYTHON_DOTENV_DISABLED=1`; `node scripts/coupon_audit_check.cjs` với PLAYWRIGHT_MODULE trỏ Playwright đang cài. Chưa triển khai hosting production.
