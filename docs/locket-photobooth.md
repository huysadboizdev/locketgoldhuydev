# Locket Gold - Photobooth & Spotify Premium

> Module này đã ngừng nhận gói/đơn mới khi chuyển sang **Locket Gold Pro 4 in 1**. Nội dung dưới đây chỉ dùng để hiểu và xử lý lịch sử; xem [module Pro](locket-pro-module.md) để tạo gói mới. Việc thay module không tự tạo gói Pro hoặc chuyển đổi đơn cũ.

Module tra cứu username và Gold trực tiếp từ Locket, dùng thanh toán QR/Coin hiện có và bàn giao DNS thủ công bởi admin. Nguồn tra cứu ưu tiên Account Pool; khi không có pool, cần cấu hình `REVENUECAT_PUBLIC_KEY` và tra cứu bằng @username/link hồ sơ công khai. Đây là nhóm gói Locket riêng, không phải dịch vụ Spotify độc lập hay gói Locket key.

## Tạo gói

1. Vào **Admin → Gói dịch vụ → Thêm gói mới**.
2. Chọn dịch vụ **Locket Gold**.
3. Ở **Nguồn kích hoạt (Provider)**, chọn **Locket Gold - Photobooth & Spotify Premium**.
4. Nhập tên gói, slug, giá, thời hạn, quyền lợi và nền tảng hỗ trợ, rồi lưu.

Không tạo sẵn gói hoặc đổi giá gói cũ. Giá vẫn theo quy tắc hiện tại: số dương, chia hết cho 1.000đ. Thời hạn dùng số ngày; từ 3.650 ngày trở lên giao diện danh mục hiện là “Vĩnh viễn” theo định dạng sẵn có. Chưa mở rộng cơ chế gói miễn phí.

Hai luồng iOS/Android được cố định thành admin xử lý ở cả giao diện và backend; nền tảng không hỗ trợ vẫn bị chặn. Không gọi worker Locket/LunaKey và không tự hoàn thành sau một khoảng thời gian.

## Khách hàng

Chọn danh mục module → chọn gói → chọn thiết bị → tra cứu username và kiểm tra Gold như cũ → cung cấp số Zalo hoặc link Facebook (ít nhất một, có thể nhập cả hai) → thanh toán QR/Coin → chờ admin. Thông tin đã nhập phải hợp lệ; không cho đặt đơn khi bỏ trống cả hai.

Tài khoản đang có Gold (hoặc chưa xác định được trạng thái Gold) bị chặn theo kết quả tra cứu trực tiếp; đơn trùng đang xử lý vẫn bị chặn. Mã xác minh tra cứu được backend kiểm tra theo người dùng, gói và hạn hiệu lực trước khi nhận thanh toán. Username và UID đã xác minh được giữ trong đơn để admin xử lý. DNS không được lấy từ cấu hình chung hoặc cấp qua API tải mobileconfig của đơn này. Nếu chỉ có nguồn công khai, cần nhập @username/link hồ sơ; không dùng UID hoặc link mời chưa xác minh.

## Admin xử lý

Trong **Đơn hàng**, lọc dịch vụ theo tên module. Kiểm tra username Locket và thông tin liên hệ, chọn **Nhận xử lý**, thực hiện dịch vụ và gửi DNS trực tiếp cho khách. Sau khi bàn giao mới xác nhận **Hoàn tất**.

Trạng thái: `awaiting_payment → paid → processing → completed`. Cơ chế hủy/hoàn tiền, phân quyền, chống xử lý trùng và audit tiếp tục dùng nền hiện có. Ghi chú admin trong đơn hiện được hiển thị cho khách, nên chỉ nhập nội dung bàn giao phù hợp.

Mã nội bộ: `activation_provider=manual_locket`, `service_type=locket`, `fulfillment_mode=manual_contact`. Không cần migration schema cho đơn thủ công. Endpoint `/api/locket/lookup` và alias cũ `/api/lunakey/lookup` đều tạo token xác minh trên backend. Tra cứu không sử dụng `LUNAKEY_API_KEY` và không phụ thuộc hai cờ API/worker cũ. Không cần ánh xạ category của gói vì không gọi API mua gói. Khi nguồn tra cứu/Gold lỗi, hệ thống chặn trước thanh toán, không giả định tài khoản chưa có Gold.
