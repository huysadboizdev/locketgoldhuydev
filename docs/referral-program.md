# Referral và quà Locket Gold

Mỗi tài khoản khách có mã và link riêng tại **Dashboard → Giới thiệu bạn bè** (`/dashboard?tab=referrals`). Trên mobile, mở **Thêm → Giới thiệu bạn bè**.

## Quy tắc

- Người mới đăng ký qua link được gắn người giới thiệu ngay khi tạo tài khoản, cả email và Google. Tài khoản đã tồn tại không được gắn mới.
- Mỗi người được mời chỉ được tính một lần khi có đơn mua gói trả tiền và hoàn tất giao. Không tính nạp ví, dùng thử, đơn miễn phí, hủy/hoàn hoặc thất bại.
- Mọi gói mua hợp lệ đều đóng góp **1 điểm**, không tăng theo giá hoặc thời hạn. Phần thưởng lấy từ **danh mục key Locket Gold** (`netflix_products`, loại sản phẩm `locket`), không lấy từ gói Locket Pro trong bảng `plans`.
- Đạt **từ 12 điểm** mở quyền nhận **một quà**. Khách chọn một trong bốn thời hạn Gold **1, 3, 6 hoặc 12 tháng** đang còn hàng; mọi lựa chọn có cùng điều kiện 12 điểm.
- Đủ điểm hoặc gửi yêu cầu chưa reset: 12 người vẫn hiện 12/12, 13 người hiện 13/12. Mỗi tài khoản chỉ có một yêu cầu đang xử lý. Hệ thống giữ đúng mã sản phẩm và thời hạn đã chọn.
- **Sau khi giao key thành công, dùng toàn bộ điểm hiện tại và đưa tiến độ về 0**, kể cả điểm thêm trong lúc chờ. Ví dụ: có 15 điểm, nhận gói Gold 1 tháng thì cả 15 điểm được dùng. Người mới đủ điều kiện sau giao dịch hoàn tất bắt đầu vòng tiếp theo. Lịch sử quà, số điểm đã dùng và tổng người giới thiệu vẫn còn.
- Khách nhận key và tự thực hiện kích hoạt ở trang đích như luồng mua Locket Gold hiện tại; đổi thưởng không cần nhập tài khoản Locket nhận thưởng. Giao key chưa xác nhận tài khoản đã kích hoạt Gold.

## Mở chương trình

1. Trong **Admin → Netflix & Locket key**, đồng bộ danh mục và bật các gói Locket Gold 1/3/6/12 tháng. Không tự tạo hoặc đoán mã sản phẩm nhà cung cấp.
2. Mở **Admin → Giới thiệu & thưởng** (`/admin?tab=referrals`).
3. Kiểm tra danh sách nguồn thưởng Locket Gold, bật **Ghi nhận referral**, bật **Đổi thưởng**, rồi lưu. Không cần chọn gói Pro hoặc một gói tháng thủ công.
4. Kiểm tra luồng bằng tài khoản thử. Không tự tạo đơn mua hoặc gọi nhà cung cấp để kiểm thử bộ mã.

Mặc định hai công tắc đều tắt. Cập nhật mã không tự đặt đơn với nhà cung cấp. Khi khách chủ động đổi thưởng, worker giao key hiện có xử lý đúng sản phẩm đã được giữ trong đơn. Cần nguồn key, mã hóa key và worker được cấu hình như chức năng bán Locket Gold hiện tại. Thay đổi danh mục sau khi đặt thưởng không thay mã/thời hạn đã chốt trên đơn.

Đơn lần đầu đủ điều kiện trong lúc tắt ghi nhận không được tính bù sau khi bật lại hoặc khởi động lại server. Người được mời chưa từng được ghi thưởng có thể được xét từ một đơn mua mới sau khi chương trình hoạt động trở lại. Công tắc đổi thưởng độc lập với công tắc ghi nhận: tạm ngưng nhận lượt mới vẫn có thể cho dùng điểm cũ.

## Giao thưởng

- Khi xác nhận đổi, giữ quyền nhận quà, giữ tồn kho dùng chung với cửa hàng và tạo công việc giao key bền vững trong cùng giao dịch dữ liệu. Điểm vẫn hiển thị trong lúc chờ.
- Đơn thưởng có nguồn `funding_source=referral`, giá thanh toán bằng 0; không trừ Coin, tạo QR hay phát sinh thưởng referral mới từ chính đơn quà.
- Worker hiện có giao đúng key Locket Gold. Lưu key, đánh dấu đã giao và dùng toàn bộ điểm trong cùng giao dịch dữ liệu. Lịch sử thưởng ghi số điểm thực dùng, có nút **Xem key thưởng** để tiếp tục kích hoạt.
- Nếu xác định không giao được, trả quyền nhận quà và giữ điểm. Nếu kết quả chưa rõ, giữ yêu cầu và chuyển đối soát; không tự tạo yêu cầu mua key mới.
- Admin xem và đối soát đơn tại **Giao dịch**. Không đánh dấu giao thành công thủ công cho đơn thưởng mới khi chưa có key thực tế.
- Những yêu cầu thủ công cũ vẫn giữ dữ liệu, tài khoản nhận và lịch sử xử lý của chúng. Dữ liệu vòng tự chốt cũ không làm điểm hiện tại tự về 0; quyền lợi đã giao được đối chiếu để tránh tính lại điểm đã sử dụng.
- Sau khi phát sinh điểm hoặc yêu cầu quà Gold, không chuyển cấu hình trở lại cơ chế tháng cũ để tránh dùng lại điểm đã tiêu. Việc xử lý các yêu cầu thủ công cũ vẫn được giữ.

## Hoàn tiền và dữ liệu

- Đơn nguồn bị thu hồi giảm 1 điểm. Người đã từng được tính không được tính lại bằng đơn khác, kể cả sau khi reset.
- Nếu điểm còn dưới 12 trước lần worker đầu tiên mua key, hủy yêu cầu và trả kho. Nếu đã thử giao nhưng chưa rõ kết quả, chuyển đối soát và không tự gửi lại.
- Đơn nguồn bị thu hồi sau khi đã dùng điểm tạo khoản cần bù nội bộ; điểm mới bù khoản này trước. Không trừ Coin hoặc tự thu tiền.
- SQLite ghi nhận thay đổi điều kiện mua hàng trong cùng giao dịch với đơn activation/key và chứng cứ thanh toán. Khi xem dữ liệu hoặc đổi/giao thưởng, hệ thống phát lại các sự kiện theo đúng thứ tự để cập nhật sổ điểm. Đủ 12 đơn rồi có một đơn hoàn tiền trước lần xem đầu tiên thì còn 11 điểm, chưa được nhận quà.
- Migration được chạy khi ứng dụng khởi tạo. Sao lưu SQLite nhất quán trước khi đưa bản cập nhật lên môi trường đang sử dụng.
- Database chính được chọn bằng `LOCKET_DB`. Kiểm thử backend sử dụng database tạm riêng, không dùng dữ liệu vận hành.
