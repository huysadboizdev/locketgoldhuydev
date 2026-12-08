# Kiểm tra tổng thể source/local — 08/12/2026

Phạm vi: giao diện và các thay đổi gần đây ở admin/người dùng, popup đăng nhập, mã giảm giá, Pro thủ công, cửa hàng key, lịch sử đơn và thanh toán. Kiểm thử dùng SQLite tạm và API browser giả lập; không mua/kích hoạt hoặc tạo coupon thật. Không xuất bản hosting trong lượt kiểm tra.

## Lỗi tìm thấy và đã sửa

`useSiteSettings` có thể nhận nhiều request đồng thời khi tự tải lại mỗi 10 giây hoặc người dùng bấm thử lại. Request cũ về sau có thể ghi đè cấu hình mới, báo offline sai sau một lượt tải mới thành công, hoặc cập nhật state sau khi ngừng polling.

Đã tái hiện ba lỗi này bằng tests thất bại, rồi thêm số thứ tự request và vô hiệu hóa request khi cleanup. Background polling không tạo request mới khi lượt tải trước chưa xong, tránh bỏ qua liên tục kết quả trên mạng chậm hơn chu kỳ 10 giây. Retry thủ công vẫn thực hiện được. Test thứ tư tái hiện polling chồng trước sửa. Cả bốn regression tests đã đạt.

Files: `frontend/src/hooks/useSiteSettings.ts`, `frontend/src/tests/SiteSettingsFreshness.test.tsx`. Không đổi cấu hình popup, mã giảm giá, giá gói hoặc dữ liệu đơn.

## Kết quả

- Frontend toàn bộ **394 tests đạt**. Báo cáo: `C:/Users/Admin/AppData/Local/Temp/site-audit-final-frontend.json`.
- Backend toàn bộ **42 module đạt** qua `run_tests_isolated.py`, gồm 38 tests popup đăng nhập và các luồng Coupon/Coin/VietQR/Pro/keyshop/đơn hàng.
- Production build và kiểm tra whitespace diff đạt.
- **108 trường hợp responsive đạt**, không failures/runtime errors: Chromium/WebKit, admin giao dịch/form gói/cửa hàng key, danh mục người dùng, đơn chung, chi tiết key/QR/thủ công. Báo cáo/ảnh: `C:/Users/Admin/AppData/Local/Temp/locket-new-responsive-khj0HC`.
- **30 trường hợp popup/login/ưu đãi đạt** trên bản sửa cuối sau khi build đã xong: đăng nhập, F5 không lặp, lời chào thường/ngày lễ, handoff coupon tới review và admin preview không lưu. Không runtime errors. Báo cáo/ảnh: `C:/Users/Admin/AppData/Local/Temp/login-notice-giz78C`. Lượt chạy browser ban đầu bị timeout khi mã đang được hot reload; kết quả cuối dùng bản ổn định và đạt toàn bộ.
- Backend local health thành công; cấu hình đọc được tại thời điểm kiểm tra: popup đăng nhập bật, revision 2, theme Christmas.

## Điểm còn lưu ý

Build còn cảnh báo bundle JavaScript chính khoảng **583 kB minified / 175 kB gzip**, vượt ngưỡng cảnh báo 500 kB của Vite. Đây là hạng mục tối ưu tải trang, không phải lỗi build hay thanh toán. Chưa thay cấu trúc bundle trong lượt sửa lỗi này.

Kiểm tra source/local và dữ liệu giả không thay thế xác nhận nhà cung cấp hoặc thanh toán thật ở môi trường triển khai.
