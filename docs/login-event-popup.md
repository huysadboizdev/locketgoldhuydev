# Popup chào đăng nhập và sự kiện

Đã triển khai source/local ngày 08/12/2026 theo login-event-popup-plan.md. Không triển khai hosting, tạo coupon thật hay tự gửi mua/kích hoạt trong kiểm thử.

## Sử dụng trong admin

Vào **Admin → Hệ thống → Popup Thông Báo**. Khối **Lời chào, sự kiện và ưu đãi sau đăng nhập** nằm trên phần cấu hình popup toàn trang cũ.

1. Bật/tắt **Bật lời chào sau đăng nhập**.
2. Chọn **Mẫu lời chào**: ngày thường, một trong bảy dịp lễ, hoặc thông báo ưu tiên riêng. Sửa tiêu đề, nội dung, biểu tượng và CTA; `{tên}`/`{name}` được thay bằng tên khách dưới dạng text.
3. Nếu muốn kèm ưu đãi, tìm/chọn mã đã tạo. Thông tin mức giảm, điều kiện, thời gian và gói áp dụng lấy từ coupon thật. Mẫu sự kiện có năm áp dụng mã để tránh tự quảng cáo lại ưu đãi năm cũ; Tết dùng năm của ngày Tết.
4. Thông báo riêng có khoảng bắt đầu/kết thúc, nhập theo giờ trên thiết bị. Sự kiện dùng lịch server cùng giao diện lễ; đổi theme thủ công không tự công bố coupon ngoài lịch.
5. **Xem thử lời chào** dùng bản đang soạn; có tình huống mã khả dụng/không khả dụng, khung điện thoại và nền tối. Nút trong preview bị vô hiệu hóa, không điều hướng, lưu dấu đã xem, tạo đơn hoặc tiêu lượt coupon.
6. Bấm **Lưu lời chào và sự kiện** để áp dụng. Bản nháp được giữ khi tự làm mới; có nút khôi phục bản đã lưu. Các lỗi tải/lưu/xem thử hiển thị trong khối tương ứng.

Cấu hình mới mặc định tắt nếu chưa có dữ liệu; không ghi đè nội dung popup cũ. Tại kiểm tra health sau nạp backend, cấu hình local đang **enabled=true, revision=2**; giữ nguyên cấu hình đã lưu này.

## Hành vi khách

- Sau mỗi login password/Google hoặc đăng ký nhận phiên mới, hệ thống nhận diện một lượt đăng nhập. Phiên khôi phục, F5, đổi tab trong dashboard và refresh token không tạo lượt mới. Đóng popup rồi F5 không hiện lại; logout/login lại được chào lần mới.
- Dấu đã xem lưu theo user và định danh lượt login, không lưu access/refresh token hay thông tin tài khoản. Trình duyệt chặn storage vẫn có fallback trong vòng đời trang; không cam kết đồng bộ đã xem xuyên thiết bị.
- Hiện trong dashboard người dùng, không hiện trên admin hoặc khi còn phản hồi đăng nhập, bảo trì/offline, hộp thoại, QR, review hoặc tiến trình giao dịch đang bận. Lời chào dashboard tự động của tinh linh được thay bằng popup mới khi bật tính năng; tinh linh vẫn mở thủ công.
- Chọn thông báo ưu tiên riêng đang hiệu lực trước, rồi sự kiện theo lịch server và cuối cùng lời chào thường ngày. Hết coupon hoặc không đủ điều kiện thì bỏ thẻ mã; mẫu bật “chỉ hiện khi mã đủ điều kiện” được bỏ qua để chọn mẫu dự phòng.
- Khi coupon/sự kiện chạm thời điểm hết hiệu lực, đồng hồ tương đối theo server loại nội dung cũ và tải lại dữ liệu. Popup đợi sau hộp thoại cũng kiểm tra lại trước khi xuất hiện.
- **Sao chép** không đổi đơn; clipboard lỗi vẫn chọn được mã thủ công. **Dùng ưu đãi** kiểm tra lại điều kiện ngay, chuyển tới Pro/gói phù hợp và mang theo mã. Một gói Pro phù hợp được chọn sẵn; nhiều gói thì khách chọn. Tại bước thanh toán, mã được validate lại và giá cuối cùng vẫn phải qua review/xác nhận mua.
- Đóng lời chào trong lúc kiểm tra mã vô hiệu hóa phản hồi đang chờ, không tự điều hướng sau đó. Đổi tài khoản/gói không nhận mã hoặc kết quả bất đồng bộ của người/gói trước.
- Chỉ hỗ trợ coupon của gói dịch vụ Pro đang bán. Không quảng cáo áp dụng được cho key Netflix/Locket hay nạp ví. Mã hết hạn/hết lượt/không hợp gói hoặc mức giảm làm tròn bằng 0 không được quảng cáo như ưu đãi hợp lệ.

## API và dữ liệu

- `GET /api/me/login-notice`: xác thực tài khoản; trả thông báo/coupon phù hợp, `server_now` và `valid_until`; không giữ hay tiêu lượt.
- `GET/PUT /api/admin/login-notice`: cấu hình riêng trong site setting `login_notice`, revision tăng khi nội dung thực sự đổi.
- `POST /api/admin/login-notice/preview`: validate bản nháp rồi dựng preview, không lưu config hoặc thay quota.
- Public site settings chỉ trả `login_notice.enabled/revision`. Bản cấu hình và mã có điều kiện được đọc qua endpoint có xác thực.
- Coupon đã gắn rồi bị xóa không làm khóa việc tắt hoặc sửa thông báo; lựa chọn ID không tồn tại mới vẫn bị từ chối. Preview và lời chào loại mã đã xóa.

## Xác minh local

- **390 frontend tests đạt**, gồm phiên password/Google/refresh/F5/logout, admin draft, stale request, coupon handoff, expiry theo server và đóng khi request chậm.
- **42 module backend đạt** khi chạy riêng tiến trình, gồm **38 tests login notice**, 18 coupon/popup và 68 checkout review.
- Production build thành công; còn cảnh báo bundle chunk >500 kB.
- **30 trường hợp browser đạt**, không lỗi runtime: Chromium/WebKit, 320/390/768/812/1536px, sáng/tối/ngang; login thật bằng UI với API giả, F5 không lặp, legacy/tinh linh không bật chồng, ưu đãi tới review và admin preview không lưu.
- Rà soát độc lập đã xử lý ba lỗi P2: expiry khi chờ, đóng khi action chậm và coupon bị xóa làm khóa lưu config. Không còn P1/P2 được phát hiện trong phạm vi rà soát.
- Backend local đã được khởi động lại; health thành công và route mới trả OPTIONS 200. Không sửa dữ liệu giá/gói/coupon lịch sử.

Ảnh và kết quả: `C:/Users/Admin/AppData/Local/Temp/login-notice-8p0P0b`. Báo cáo frontend: `C:/Users/Admin/AppData/Local/Temp/login-notice-final-frontend.json`. Chạy browser lại với `node scripts/login_notice_check.cjs` và `PLAYWRIGHT_MODULE` trỏ bản Playwright cài sẵn.
