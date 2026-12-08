# Spotify Premium

> Spotify bán riêng đã ngừng nhận gói/đơn mới khi chuyển sang **Locket Gold Pro 4 in 1**. Các endpoint và nội dung dưới đây được giữ để xử lý lịch sử, thanh toán cũ, hoàn tiền và đơn đang xử lý. Xem [module Pro](locket-pro-module.md) để tạo gói mới; module Pro không tự nhận giá/quyền lợi của Spotify cũ.

## Module/API riêng

Spotify dùng blueprint `backend/locket/spotify`, frontend `api/spotify.ts` và `SpotifyCheckout.tsx`. API danh mục, đơn Coin, QR, trạng thái, hủy và tạo lại QR đều nằm dưới `/api/spotify/*`. API Locket từ chối gói/tham chiếu thanh toán Spotify; API Spotify cũng từ chối gói Locket. Ví, sổ thanh toán và xác nhận SePay là hạ tầng dùng chung, không gọi API kích hoạt Locket/LunaKey.

UID được lưu trong `spotify_uid`, không dùng `locket_username`. Migration chuyển UID đơn Spotify cũ và gắn loại dịch vụ cho cả chuỗi thanh toán QR đã tạo lại, giữ nguyên mã đơn, giá và mốc thanh toán/hoàn thành. Thời hạn mới có giá trị và đơn vị ngày/tháng/năm. Với dữ liệu cũ chưa có đơn vị, migration nhận diện thời hạn trong tên khi số ngày là mặc định 30 hoặc đã khớp, ví dụ gói 6 tháng bị để 30 ngày được sửa thành 6 tháng/180 ngày. Giá bán, mô tả tùy chỉnh và snapshot đơn đã mua không bị sửa.

Danh mục và chi tiết Spotify không có huy hiệu thiết bị iOS/Android; mô tả mặc định là Spotify. Danh sách đơn có tab Spotify riêng. Sau thanh toán Coin/QR, bot Telegram nhận mã đơn, gói, giá, UID/link Spotify và thông tin Zalo/Facebook nếu có. Yêu cầu lặp không gửi thêm thông báo đơn. Chưa thanh toán không gửi thông báo. Không gửi tin thử tới bot thật trong kiểm thử.

Khởi động lại backend để chạy migration và nạp API mới, sau đó tải lại frontend. Cần triển khai cả hai phía cùng phiên bản.

Trong Admin → Gói dịch vụ, tạo gói và chọn **Spotify Premium**. Nhập giá bán, thời hạn, mô tả và quyền lợi thực tế rồi mở bán. Module không tự đặt giá bán hoặc tạo gói đang mở bán.

Khách chọn gói và dán liên kết hồ sơ Spotify (`https://open.spotify.com/user/UID`) được sao chép trong ứng dụng. Form chỉ nhận link hồ sơ HTTPS; khách không cần tự tìm UID. Link có tham số `?si=...&utm_source=copy-link` vẫn hợp lệ: frontend tách UID trước khi gửi API. API giữ hỗ trợ UID/URI cho hợp đồng dữ liệu hiện có. Zalo và Facebook là tùy chọn. Link bài hát/playlist/album không được chấp nhận. Bản này kiểm tra định dạng, không gọi API xác minh tài khoản hoặc tự nâng cấp Spotify.

Ngay bên dưới ô liên kết có hướng dẫn ba bước: **Xem hồ sơ → Nhấn biểu tượng chia sẻ → Sao chép đường liên kết**, dùng ảnh đã đánh dấu xanh từ ảnh người dùng cung cấp. Ảnh nằm tại `frontend/src/assets/spotify/spotify-profile-guide.png` và được Vite build vào `/assets/` với tên có hash để đi cùng bundle production; khách có thể nhấn ảnh hoặc “Phóng to hướng dẫn” để mở ảnh lớn trên điện thoại. Component `SpotifyProfileGuide.tsx` giữ nội dung hướng dẫn bằng văn bản để đọc được cả khi ảnh chưa tải.

Sau khi gửi thông tin mới hiển thị thanh toán Coin/VietQR. Sau khi xác nhận đã thanh toán, đơn chuyển sang `processing`, lưu `paid_at` và `auto_complete_at = paid_at + 3600`. Admin có thể nhấn Hoàn thành sớm. Nếu chưa cập nhật, backend tự chuyển đơn sang Hoàn thành khi đủ 60 phút. Đây là quy tắc trạng thái theo thời gian do shop chọn, không xác nhận nâng cấp thực tế.

Khách thấy thời gian chờ dự kiến 30 phút–1 giờ, nhắc kiểm tra Zalo/Facebook và tin nhắn chờ. Nếu không để lại liên hệ, khách được hướng dẫn theo dõi đơn và liên hệ hỗ trợ kèm mã đơn.

Admin có bộ lọc Spotify, UID/link hồ sơ, thông tin liên hệ, mốc tự hoàn thành và nguồn hoàn thành (`manual` / `automatic`). Danh sách chờ admin bao gồm đơn Spotify đang xử lý. Đơn chưa thanh toán, đã hủy, thất bại hoặc hoàn tiền không tự hoàn thành.

Migration tự chạy khi backend khởi động. Gói và đơn cũ mặc định thuộc Locket. Dịch vụ được chụp riêng trên đơn để việc sửa gói sau này không đổi luồng đơn cũ. Mốc thanh toán được lưu trong SQLite, không dùng bộ đếm trên trình duyệt.

Worker kiểm tra mỗi 5 giây; request cũng đối soát đơn quá hạn sau khởi động lại. Backend phải đang chạy để worker hoạt động. Nếu ngừng backend, đơn quá hạn được hoàn thành khi backend chạy lại. Có thể tắt worker bằng `SPOTIFY_COMPLETION_WORKER_ENABLED=0` khi kiểm thử; đối soát trên request vẫn hoạt động.

Kiểm tra:

```powershell
.venv/Scripts/python.exe -m pytest backend/tests/test_spotify_flows.py -q -p no:cacheprovider
cd frontend
npm.cmd test
npm.cmd run build
```
