# Locket Gold Pro 4 in 1

Module admin xử lý thủ công. Module không tạo sẵn gói, giá, thời hạn, quyền lợi, quà tặng hoặc nội dung giảm giá. Shop tự nhập và mở bán từng gói trong Admin.

## Tạo gói

1. Mở Admin → Gói dịch vụ → Thêm gói mới.
2. Trong ô **Dịch vụ** ở đầu form, chọn **Locket Gold Pro 4 in 1**. Nguồn kích hoạt và luồng thủ công được chọn/khóa tự động.
3. Nhập tên gói, slug, giá VND, thời hạn ngày, mô tả và quyền lợi thực tế. Giá Coin tính từ giá VND theo tỷ lệ hiện tại; trường thương mại không điền sẵn.
4. Chọn nền tảng, lưu và bật gói khi sẵn sàng bán.

Mã nội bộ: `activation_provider=manual_locket_pro`, `service_type=locket`. Nền tảng được hỗ trợ luôn dùng `manual_contact`. Module nhận username hoặc link Locket hợp lệ và ít nhất một liên hệ Zalo/Facebook. Backend kiểm tra định dạng ngay tại hệ thống, không yêu cầu lookup token, UID hay kiểm tra Gold. Độ sẵn sàng của nguồn tra cứu không chặn gói Pro; không gọi API mua key hay worker kích hoạt trả phí.

## Bàn giao

Khách chọn gói, nhập username/link tài khoản cần làm và gửi liên hệ, thanh toán Coin/VietQR rồi theo dõi đơn. Admin chỉ nhận việc sau khi thanh toán được xác nhận, bàn giao theo đúng quyền lợi gói đã bán và xác nhận hoàn tất. Tài khoản đang có Gold hay đã hết Gold không bị chặn ở bước nhập. Không tự hoàn tất sau 60 phút, không mặc định hứa tặng ứng dụng hoặc gửi DNS. Nội dung bàn giao cụ thể do shop cấu hình và thực hiện.

Tinh linh mở Pro trực tiếp tại `/dashboard?tab=wizard&service=pro`, chỉ hiện gói Pro. Khách chọn gói tự do; bước nhập tài khoản có một ô username/link và nút tiếp tục, không có nút Tra cứu hoặc thẻ Gold/UID/gia hạn. Nút **Chưa biết lấy link hoặc username?** mở ảnh hồ sơ minh họa, khoanh sáng dòng link và Sao chép liên kết. Tinh linh tạm ẩn khi xem ảnh, tiếp tục đúng bước sau khi đóng. Hộp ảnh cuộn được trên điện thoại, nút đóng và quay lại luôn truy cập được. Ảnh là tài nguyên Huy Dev có sẵn trong source; chú thích nhắc khách dùng thông tin của chính mình.

Trước mua, bảng kiểm tra lấy giá/thời hạn từ server và hiển thị đúng username/link, liên hệ, tổng tiền; chỉ xác nhận mới tạo đơn Coin hoặc VietQR. Bảng này vẫn hoạt động khi tắt tinh linh. Xem [luồng khách hàng và cờ triển khai review](keyshop-transition.md#luồng-khách-hàng).

## Đầu vào và bảo toàn đơn hàng (08/12/2026)

- Nhận username ASCII 1–64 ký tự (`@` đầu là tùy chọn), link `https://locket.cam/<username>` hoặc `https://locket.camera/links/<mã chia sẻ>`; hỗ trợ dạng không ghi `https://`, `www` và một dấu `/` cuối.
- Giữ đúng dạng username hoặc URL đã chuẩn hóa trong review và snapshot để admin sử dụng. Không tạo UID giả hay suy đoán trạng thái Gold. Admin và lịch sử hiển thị URL nguyên dạng, không thêm `@` trước URL.
- Từ chối host lạ, scheme không hỗ trợ, query/fragment, thông tin user/password, cổng, đường dẫn dư, ký tự điều khiển và dữ liệu quá dài. Frontend và backend dùng cùng quy tắc; mã chia sẻ là dữ liệu opaque.
- Chặn đơn đang thanh toán xong/đang xử lý cho cùng tài khoản, kể cả nhập lần đầu bằng username rồi dùng link hồ sơ hoặc ngược lại. Kiểm tra được lặp lại trong transaction Coin/QR để chặn race. Link chia sẻ chỉ so khớp chính nó, không suy ra username; token phân biệt hoa/thường.
- Các provider khác giữ cơ chế lookup/Gold hiện có. Không đổi schema hay sửa đơn lịch sử; không gọi API bên ngoài khi kiểm thử.
- Kiểm tra giao diện: 54 trường hợp trên Chromium/WebKit với 320×568, 568×320 và 1536×960, có hướng dẫn đang hoạt động, mở/đóng ảnh, nhập URL, liên hệ và xác nhận thanh toán; không ghi nhận lỗi runtime hoặc tràn ngang. Ảnh/kết quả: `C:\Users\Admin\AppData\Local\Temp\purchase-guide-responsive-mqUvWb`.
- Kết quả 08/12: frontend 56 file / 340 test qua và build qua; backend toàn bộ 41 module qua trong tiến trình riêng, gồm 77 test đầu vào Pro/chống trùng/race. Thông báo đơn trả tiền hiển thị URL nguyên dạng (không thêm `@`), kiểm tra riêng 8 test và 2 subtest qua. Các kiểm tra dùng fixture, không gửi thông báo Telegram thật hay mua/kích hoạt bên ngoài.

## Hướng dẫn nhận link và cài đặt Pro — 08/12/2026

- Thông báo khi chọn gói/nhập liên hệ và sau thanh toán nói rõ admin cấp link tải/cài đặt qua Zalo/Facebook đã đăng ký. Không tạo link tải giả hoặc dùng cấu hình DNS của nguồn khác cho Pro.
- Màn hình kết quả thanh toán và chi tiết đơn iOS Pro đã thanh toán/đang xử lý/hoàn thành có cùng hướng dẫn: mở link admin cấp bằng Safari; cài hồ sơ trong Cài đặt; bật tin cậy đúng chứng chỉ admin chỉ dẫn; xóa Locket, tải lại từ App Store và đăng nhập tài khoản cũ. Khách được nhắc chờ link trước khi thực hiện. Mật mã mở khóa chỉ nhập trong Cài đặt iPhone.
- Đơn chưa thanh toán, đã hủy, hoàn tiền hoặc thất bại không hiện phần cài đặt. Hoàn tất bàn giao trên hệ thống không tự xác nhận khách đã cài trên máy. Android và Gold thường không nhận bộ hướng dẫn iOS Pro này.
- Admin thấy lời nhắc cấp link và hướng dẫn khách trước khi xác nhận hoàn tất. Cơ chế thanh toán, giá gói và bàn giao thủ công giữ nguyên.
- Xác minh local: toàn bộ 369 frontend tests đạt; 31 tests liên quan được chạy lại với kiểm tra màn hình sau mua; production build thành công (còn cảnh báo chunk >500 kB). Chromium/WebKit đạt 24 trường hợp iOS Pro trả tiền với sáng/tối, 320/390/812/1536px và kiểm tra thêm đơn chưa trả tiền. Không lỗi runtime/tràn ngang; có thể cuộn tới bước cuối và nút đóng. Dữ liệu kiểm thử giả, không mua/kích hoạt/tải cấu hình thật. Ảnh và báo cáo: `C:/Users/Admin/AppData/Local/Temp/pro-installation-UolBmk`.

## Module cũ (lưu trữ)

Photobooth (`manual_locket`) và Spotify bán riêng không còn nhận gói/đơn/QR mới. Các mục này không xuất hiện như danh mục mua mới. Lịch sử vẫn giữ nhãn và snapshot cũ, admin vẫn xử lý/hoàn tiền các đơn đã mua. Không đổi tên hoặc provider của đơn cũ thành Pro.

Từ thư mục backend, xem trước: `python retire_replaced_modules.py`. Sau khi backup DB, áp dụng: `python retire_replaced_modules.py --apply`. Có thể chỉ định `--database /path/to/existing.db`. Công cụ chỉ đặt `is_active=0` cho gói Photobooth/Spotify đang mở; không xóa đơn, coupon, thanh toán, không chèn gói Pro. Gói cũ có thể xem trong Admin với trạng thái ngừng bán.

Cửa hàng Netflix & Locket key và cấu hình API key được giữ riêng, không nằm trong migration này.

## Kết quả local ngày 2026-12-07

- Kiểm thử: 34 module backend chạy riêng tiến trình đạt; frontend 40 file/195 test đạt; build production đạt. Rà soát đã sửa trường hợp thiếu thời hạn qua provider viết hoa/có khoảng trắng, hướng dẫn nguồn tra cứu và thời hạn Pro hữu hạn bị hiển thị thành vĩnh viễn.
- Đã sao lưu SQLite tại `backend/storage/transition-backups/pre-pro-module-20261207.db` (ngoài git), sau đó lưu trữ 4 gói cũ có ID 5/6/7/8. Không xóa hay sửa đơn, thanh toán, giới hạn coupon hoặc dữ liệu cửa hàng key.
- Kiểm tra sau chuyển đổi: số gói Pro vẫn bằng 0, không có gói Photobooth/Spotify đang mở bán, tổng số bản ghi gói không đổi. Module Pro chỉ là khung để admin tự tạo nội dung.
- Đã khởi động lại Flask local tại cổng 5001. Frontend tại `http://localhost:3000` phục vụ mã Pro mới; API Locket và Spotify bán riêng trả danh sách trống; cửa hàng key vẫn trả 4 gói đang có.
- Đây là triển khai local trong workspace, không phải triển khai máy chủ production. Không gọi API mua key/kích hoạt thật trong quá trình này.
