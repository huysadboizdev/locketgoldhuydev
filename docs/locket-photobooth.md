# Locket Gold - Photobooth & Spotify Premium

Module tra cứu username và Gold qua API bên thứ ba LunaKey, dùng thanh toán QR/Coin hiện có và bàn giao DNS thủ công bởi admin. Không cần tài khoản trong Account Pool. Đây là nhóm gói Locket riêng, không phải dịch vụ Spotify độc lập.

## Tạo gói

1. Vào **Admin → Gói dịch vụ → Thêm gói mới**.
2. Chọn dịch vụ **Locket Gold**.
3. Ở **Nguồn kích hoạt (Provider)**, chọn **Locket Gold - Photobooth & Spotify Premium**.
4. Nhập tên gói, slug, giá, thời hạn, quyền lợi và nền tảng hỗ trợ, rồi lưu.

Không tạo sẵn gói hoặc đổi giá gói cũ. Giá vẫn theo quy tắc hiện tại: số dương, chia hết cho 1.000đ. Thời hạn dùng số ngày; từ 3.650 ngày trở lên giao diện danh mục hiện là “Vĩnh viễn” theo định dạng sẵn có. Chưa mở rộng cơ chế gói miễn phí.

Hai luồng iOS/Android được cố định thành admin xử lý ở cả giao diện và backend; nền tảng không hỗ trợ vẫn bị chặn. Không gọi worker Locket/LunaKey và không tự hoàn thành sau một khoảng thời gian.

## Khách hàng

Chọn danh mục module → chọn gói → chọn thiết bị → tra cứu username và kiểm tra Gold như cũ → cung cấp số Zalo hoặc link Facebook (ít nhất một, có thể nhập cả hai) → thanh toán QR/Coin → chờ admin. Thông tin đã nhập phải hợp lệ; không cho đặt đơn khi bỏ trống cả hai.

Tài khoản đang có Gold (hoặc chưa xác định được trạng thái Gold) bị chặn theo kết quả LunaKey; đơn trùng đang xử lý vẫn bị chặn. Mã xác minh tra cứu được backend kiểm tra theo người dùng, gói và hạn hiệu lực trước khi nhận thanh toán. Username và UID đã xác minh được giữ trong đơn để admin xử lý. DNS không được lấy từ cấu hình chung hoặc cấp qua API tải mobileconfig của đơn này.

## Admin xử lý

Trong **Đơn hàng**, lọc dịch vụ theo tên module. Kiểm tra username Locket và thông tin liên hệ, chọn **Nhận xử lý**, thực hiện dịch vụ và gửi DNS trực tiếp cho khách. Sau khi bàn giao mới xác nhận **Hoàn tất**.

Trạng thái: `awaiting_payment → paid → processing → completed`. Cơ chế hủy/hoàn tiền, phân quyền, chống xử lý trùng và audit tiếp tục dùng nền hiện có. Ghi chú admin trong đơn hiện được hiển thị cho khách, nên chỉ nhập nội dung bàn giao phù hợp.

Mã nội bộ: `activation_provider=manual_locket`, `service_type=locket`, `fulfillment_mode=manual_contact`. Không cần migration schema. Bước tra cứu dùng cấu hình LunaKey hiện có trong `backend/.env` (`LUNAKEY_API_KEY` và `LUNAKEY_ENABLED=1`); không đưa API key lên frontend. Không cần ánh xạ category của gói vì không gọi API mua gói. Trạng thái tạm dừng mua tự động không chặn phần tra cứu của module thủ công.
