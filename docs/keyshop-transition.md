# Cửa hàng key Netflix và Locket

## Vị trí hiển thị trên Dashboard

Responsive được kiểm tra lại bằng `scripts/new_modules_responsive_check.cjs`: 108 lượt kiểm tra bố cục trên Chromium và WebKit, các chiều rộng 320/375/768/812/1024/1280/1536px, gồm điện thoại xoay ngang (812×375). Phạm vi gồm trang giao dịch admin, danh mục key, form tạo Pro, danh mục khách, lịch sử khách và các hộp chi tiết admin/key/QR/thủ công. Toàn bộ API được giả lập, không dùng credential hay thực hiện giao dịch thật. Đã sửa tràn tên tài khoản dài trong hộp chi tiết thủ công: thông tin xếp dọc trên màn nhỏ, giá trị dài được xuống dòng. Kết quả cuối: 108 lượt đạt, không có lỗi JavaScript/tràn ngoài khung; 29 test chức năng liên quan và TypeScript/Vite build đạt. Bảng lịch sử khách giữ cuộn ngang ở màn hẹp, bảng admin chuyển thành thẻ qua CSS hiện có. Đây là kiểm tra giả lập trình duyệt, không phải thử trên mọi thiết bị vật lý.

Gói Locket key được hiển thị ở **Locket Gold** (`/dashboard?tab=locket`) và ngay trong bước **Lựa chọn gói dịch vụ** của màn hình Pro. Bộ lọc **Tất cả** ghép gói Locket thường từ API và gói Pro do admin thêm vào cùng một lưới; **Locket Gold** lọc ngay trong màn hình đó, **Locket Gold Pro 4 in 1** chỉ hiện gói Pro. Mục **Netflix** (`/dashboard?tab=netflix`) chỉ hiển thị thẻ gói Netflix.

Danh sách ghép dùng lại bộ thanh toán key hiện có qua chế độ embedded của `NetflixStore`; giá, tồn kho và mã gói lấy nguyên từ catalog API, không tạo bản sao trong bảng gói thủ công. Coin/VietQR của gói thường vẫn mua key; chọn gói Pro vẫn vào wizard thủ công và chỉ chuyển cho admin sau thanh toán. Đổi bộ lọc không remount bộ thanh toán key nên không làm mất QR hoặc tạo thêm đơn. API key lỗi vẫn cho chọn gói Pro.

Khi yêu cầu mua key đang chạy hoặc chưa rõ kết quả, tạm chặn chọn gói thủ công (cả nút xác nhận trong modal đã mở) để giữ mã idempotency/thao tác thử lại. Khi có kết quả chắc chắn, chọn Pro hoạt động lại. QR đang chờ thanh toán vẫn có thể mở lại từ lịch sử theo luồng hiện có.

Toàn bộ lịch sử Netflix/Locket tập trung ở **Đơn kích hoạt** (`/dashboard?tab=orders`), tiêu đề **Lịch sử đơn hàng**, trong **một bảng và một phân trang chung**. Mặc định **Tất cả** hiện đơn key Netflix/Locket và đơn Locket/Pro thủ công, sắp xếp mới nhất trước; có bộ lọc **Locket Gold** và **Netflix**. Spotify được bỏ khỏi giao diện/truy vấn này; dữ liệu giao dịch cũ vẫn được lưu.

Endpoint đọc `GET /api/orders/history?service=all|locket|netflix&limit=20&offset=0` xác thực người dùng, chọn cả hai nguồn bằng UNION ALL và lọc trước bước đếm/sắp xếp/phân trang trong cùng một read snapshot SQLite. Mỗi dòng có định danh nguồn + ID để không mở nhầm đơn khi trùng ID giữa bảng. Danh sách dùng các serializer khách hàng hiện có, không trả key bí mật hoặc trường upstream nội bộ; key chỉ tải qua endpoint chi tiết của đơn thuộc tài khoản.

Nút **Xem** mở modal đúng loại đơn: key giữ bộ theo dõi thanh toán/giao key hiện có trong chế độ chỉ xem chi tiết; đơn thủ công giữ hướng dẫn và thông tin admin. Bộ xem chi tiết không tải thêm danh sách/phân trang/catalog. Nút **Làm mới chi tiết** tải lại chi tiết nếu lần mở trước gặp lỗi.

Trang mua gói Netflix/Locket và danh mục Pro thay danh sách lịch sử cuối trang bằng nút **Xem tất cả đơn hàng** dẫn về Đơn kích hoạt. QR và chi tiết giao dịch vừa mua vẫn hiện tại chỗ. Chế độ chỉ xem lịch sử không gọi catalog nên vẫn đọc được đơn cũ khi danh mục đang lỗi hoặc cửa hàng ngừng bán.

API lịch sử key cũ vẫn nhận `product_type=locket|netflix` để tương thích storefront. Bảng chung dùng endpoint history mới; chuyển bộ lọc đưa phân trang chung về trang đầu, bỏ qua phản hồi đến muộn và đóng chi tiết cũ. Nút Làm mới tải lại bảng; lịch sử tự cập nhật khi trang đang mở. Không tự tạo/hủy thanh toán khi lọc hoặc xem đơn.

Xác minh bảng chung cuối cùng: toàn bộ 36 module backend chạy riêng tiến trình đạt; frontend 43 file/225 test, TypeScript/Vite build và kiểm tra whitespace đạt. Kiểm thử gồm quyền sở hữu/redaction, lọc trước phân trang chung, thứ tự/tie/ngoài trang cuối, ID trùng giữa nguồn, loại Spotify, key đã giao, khôi phục QR sau lỗi tải chi tiết và phản hồi cũ không ghi đè trạng thái mới. Đã nạp lại Flask local; trang Orders/module mới trả HTTP 200, endpoint lịch sử mới trả 401 khi chưa đăng nhập. Không thay giá, credential hay dữ liệu giao dịch thực trong lần sửa này.

Cơ chế đồng bộ API, giá/tồn kho, mã gói, Admin quản lý giá bán, Coin/VietQR và hàng đợi giao key giữ nguyên. Bản sửa lịch sử chỉ bổ sung bộ lọc đọc dữ liệu, không thay đổi đơn đã mua hay dữ liệu thương mại.

Lần phân loại thẻ gói ban đầu: 41 file/203 test frontend và production build đạt, hash 56 file backend/API frontend khớp trước và sau thay đổi. Bản sửa lịch sử tiếp theo bổ sung kiểm thử riêng cho bộ lọc, tổng số/phân trang, quyền sở hữu đơn, phản hồi đến muộn và khôi phục QR. Không đồng bộ catalog mới hoặc tạo dữ liệu thương mại khi sửa hiển thị/lịch sử.

Xác minh bản sửa lịch sử: frontend 41 file/207 test và TypeScript/Vite build đạt; 69 test backend liên quan (history, keyshop, payments, recovery, provider responses) đạt khi chạy từng module riêng. Đã nạp lại Flask local; Dashboard, API công khai và proxy Vite đều trả HTTP 200. Các kiểm thử giao dịch dùng dữ liệu giả lập trong DB tạm.

## Luồng khách hàng

Mỗi lần mua mới bằng Coin hoặc VietQR đều mở bảng **Bạn kiểm tra lại gói trước khi mua nhé**. Bảng lấy giá, thời hạn và thông tin bàn giao từ `POST /api/checkout/review`; chỉ gửi yêu cầu mua/tạo QR sau khi khách xác nhận số tiền. Đóng bảng hoặc đổi lựa chọn trước xác nhận chưa tạo giao dịch. Các lần thử lại chưa rõ kết quả giữ cùng attempt/idempotency; đọc lại hoặc gia hạn đơn cũ tiếp tục dùng luồng hiện có.

Tinh linh hướng dẫn mở Gold tại `tab=locket`, Netflix tại `tab=netflix`, Pro tại `tab=wizard&service=pro`. Landing hướng dẫn đăng nhập/đăng ký; dashboard có lời mời hướng dẫn. F5 hỏi lại trừ khi khách chọn **Tạm ẩn trong 2 giờ**. Bước chọn gói tự do; sau đó các bước form được làm sáng và chờ thao tác thật. FAQ giải thích nâng cấp Gold không cần cung cấp iCloud.

`VITE_PURCHASE_GUIDE_ENABLED=0` ẩn tinh linh nhưng vẫn giữ bảng xác nhận mua. Backend dùng `PURCHASE_REVIEW_REQUIRED=0` trong giai đoạn tương thích; sau khi frontend gửi token đầy đủ, đặt `1` để bắt buộc review cho giao dịch mới. Token được kiểm tra bằng secret Flask của instance; replay đơn đã tạo vẫn được xử lý trước kiểm tra tuổi token.

- Locket thủ công vẫn ở nhóm gói dịch vụ, admin nhận và bàn giao như trước.
- Nhóm **Netflix & Locket key** dùng thanh toán Coin/VietQR và hàng đợi giao key hiện có. Giao key thành công không đồng nghĩa tài khoản đã kích hoạt.
- Sau mua Locket key, nút **Kích hoạt Locket** mở `https://dichvuchat.com/?tab=locket&code=...` với key của chính đơn đã giao. Khách bỏ qua nhập key, tiếp tục xác nhận tài khoản tại trang đích. Không tự kích hoạt khi tải trang/polling.
- Sau mua Netflix, nút **Sao chép và mở Netflix** bắt đầu sao chép trong click trước khi mở trang. Có nút sao chép và link mở trang riêng để dự phòng lỗi clipboard/popup.
- Không nhúng iframe: trang đích trả `X-Frame-Options: SAMEORIGIN`. Chưa xác nhận cơ chế điền sẵn Netflix; không mô phỏng form/CSRF của trang đích.

## Nguồn sản phẩm

Tiếp tục dùng `LUNAKEY_NETFLIX_API_KEY`, `LUNAKEY_NETFLIX_API_SECRET`, `NETFLIX_ENABLED`, `NETFLIX_WORKER_ENABLED` và khóa `NETFLIX_KEY_ENCRYPTION_KEY` hiện có. Tên biến, endpoint `/api/netflix/...` và bảng `netflix_*` được giữ để tương thích dữ liệu/QR cũ. Bộ xử lý chung nhận hai loại sản phẩm rõ ràng.

Trong Admin **Netflix & Locket key**, đồng bộ danh mục, kiểm tra gói/giá nhập, đặt giá bán rồi mở từng gói. Đồng bộ không tự mở bán gói mới. Không seed mã Locket phỏng đoán.

Admin **Giao dịch** (`/admin?tab=payments`) dùng **một bảng, một bộ tìm kiếm/bộ lọc và một phân trang chung**, gồm nạp ví, thanh toán gói và đơn key Netflix/Locket; bỏ hai nút chuyển danh sách. Catalog chỉ quản lý danh mục/giá/tồn kho và có nút **Xem đơn trong Giao dịch**. Các thao tác ngân hàng, đối soát/thử lại và xác nhận hoàn VietQR giữ API/audit hiện có.

Endpoint đọc `GET /api/admin/transactions` được bảo vệ bằng admin token, lọc/tìm kiếm trước khi đếm và phân trang trên hai nguồn. Mỗi đơn key chỉ có một dòng; các QR cũ/mới và khoản trả trùng được gom bằng chuỗi gia hạn có kiểm tra chủ sở hữu. Các khoản nạp ví/thanh toán không gắn với đơn key vẫn có dòng riêng, kể cả bản ghi nhà cung cấp chưa có đơn tương ứng. Không cộng trùng dòng đơn key với các QR của nó.

Nút **Xem** của đơn key giữ thông tin đối soát và toàn bộ lần thanh toán; xác nhận/từ chối một QR dùng đúng ID thanh toán, không dùng ID đơn key. Đơn rời bộ lọc sau xử lý vẫn được cập nhật qua endpoint chi tiết `/api/admin/transactions/key/<id>`. Làm mới giữ nguyên tham chiếu hoàn tiền đang nhập và chỉ tạm khóa thao tác trong lúc tải. Trạng thái bộ lọc khớp cả trạng thái đơn và các lần thanh toán liên quan, giúp tìm QR hết hạn hoặc đã trả mà không tạo dòng trùng. Các phản hồi không trả key/ciphertext, idempotency token, QR payload hoặc credential.

Bản chuyển vị trí admin ban đầu: frontend 44 file/230 test và build đạt, phần thanh toán ngân hàng được chuyển nguyên trạng. Bản gộp thành một form tiếp theo đã qua full suite 37 module backend; sau bổ sung cập nhật chi tiết độc lập, chạy lại 53 test của bốn module liên quan đều đạt. Frontend cuối cùng 45 file/236 test, TypeScript/Vite build, whitespace check và review độc lập đạt. Đã nạp lại Flask local; trang Giao dịch trả HTTP 200, hai endpoint mới trả 401 khi chưa đăng nhập. Không đổi dữ liệu thương mại, giá hay credential và không thực hiện thao tác nhà cung cấp/hoàn tiền thật trong kiểm thử.

Hợp đồng catalog được hỗ trợ: `plan` là chuỗi an toàn tối đa 80 ký tự; `product` là `netflix` hoặc `locket`; `price` và `stock` là số nguyên không âm; `available` phải đúng boolean `true` để mở nguồn hàng. Netflix giữ mã `1m/3m/6m/12m` cùng `months` đúng tương ứng. Locket cần `days` (hoặc `duration_days`) nguyên dương tối đa 36500; hoặc `months` thuộc 1/3/6/12 khi nhà cung cấp dùng thời hạn tháng. Dạng khác bị bỏ qua, không được suy đoán.

Các cột `product_type` và `duration_days`/`duration_days_snapshot` được bổ sung idempotent. Cột `months` cũ chỉ là slot tương thích cho gói Locket theo ngày; giao diện phải dùng duration_days khi có. Kiểu sản phẩm/thời hạn được chụp vào đơn; thay catalog không đổi đơn đã mua. Worker và đối soát kiểm tra loại sản phẩm theo snapshot. Key vẫn mã hóa bằng khóa cũ; không đổi khóa khi deploy.

## Locket thủ công

**Pro 4 in 1 (`manual_locket_pro`, cập nhật 08/12/2026):** chỉ nhận username hoặc link Locket do khách nhập, kiểm tra định dạng nội bộ và lưu đúng thông tin cho admin sau thanh toán. Không yêu cầu tra cứu, lookup token, UID hay trạng thái Gold. Có ảnh hướng dẫn khoanh sáng dòng link và nút sao chép; xem [module Pro](locket-pro-module.md). Các mô tả nguồn tra cứu bên dưới áp dụng cho provider thủ công cũ `manual_locket` và các luồng còn yêu cầu xác minh.

`manual_locket_service` ưu tiên hồ sơ từ Account Pool. Nếu không có pool nhưng có `REVENUECAT_PUBLIC_KEY`, chỉ tra cứu handle công khai đã xác minh UID qua `locket.cam`, sau đó đọc subscriber trực tiếp. Tên/ảnh không có được trả null; không tạo hồ sơ giả. Thiếu UID hoặc trạng thái Gold không rõ đều chặn tạo token/thanh toán. UID/link mời không được dùng để vượt bước xác minh khi dùng nguồn công khai.

Cấu hình đúng chỉ xác nhận local readiness, không khẳng định upstream đang hoạt động. Cần kiểm tra thành công với một tài khoản thử được phép trước khi công bố nguồn thay thế ổn định. Không tự gửi credential ra ngoài trong các test.

## Chuyển nguồn cũ

1. Backup SQLite bằng SQLite backup API và lưu bản sao env ngoài git.
2. Từ backend chạy `python retire_lunakey.py` để xem trước. Dry-run mở DB read-only, không khởi tạo app/schema/worker và không gọi mạng.
3. Xử lý các ID trong `blocking_order_ids`/`blocking_job_ids`. Công cụ từ chối apply khi còn tiền/QR đang xử lý hoặc job chưa đối soát.
4. Chạy `python retire_lunakey.py --apply`. Chỉ gói `activation_provider=lunakey` bị tác động: xóa gói không có tham chiếu, tắt bán gói có lịch sử/coupon liên kết. Giữ coupon_plan_rules để không vô tình biến coupon giới hạn thành coupon áp dụng toàn bộ.
5. Đặt `LUNAKEY_ENABLED=0` và `LUNAKEY_WORKER_ENABLED=0`, giữ các credential/khóa mã hóa mới. Restart backend bằng quy trình deploy hiện có.
6. QR cũ đã hết hạn vẫn xem được nhưng không được tạo QR mới cho provider đã ngừng. Tiền chuyển muộn vẫn phải đối soát theo đơn gốc, không chuyển sang mua key mới một cách ngầm định.

Production dùng `--database /var/lib/locket-gold/locket.db` nếu cần; công cụ không tự đọc `/etc/locket-gold.env` trừ khi tiến trình đã nạp biến môi trường. Không dùng bản SQLite/env local để ghi đè production.

## Kiểm thử và giới hạn xác minh

Backend: `PYTHON_DOTENV_DISABLED=1 python run_tests_isolated.py` từ backend. Các module có DB/env riêng, không dùng một tiến trình pytest chung cho toàn bộ thư mục. Frontend: `npm test`, `npm run build`.

Đã xác nhận cơ chế điền sẵn Locket bằng GET công khai với chuỗi demo; không mua, redeem hay kích hoạt key thật. Người dùng chọn hoãn gọi catalog có credential. Vì vậy danh mục Locket/quyền API thực tế và thành công tra cứu Gold upstream cần được xác minh khi vận hành; các test tích hợp dùng fixture offline. Không tự mở bán Locket khi chưa đồng bộ/duyệt sản phẩm thực tế.

## Kết quả triển khai workspace ngày 2026-12-07

- Bộ kiểm thử cuối: 32 module backend chạy riêng tiến trình đạt; frontend 40 file/191 test đạt; TypeScript/Vite build đạt. Kiểm tra diff whitespace đạt. Các cảnh báo có sẵn về pytest cache/deprecation không làm hỏng kiểm thử.
- Đã backup DB/env local vào `backend/storage/transition-backups/` (ngoài git), migrate các cột keyshop và kiểm tra foreign key.
- Đã xóa 3 gói API cũ không có tham chiếu, tắt bán 1 gói có lịch sử; giữ 1 gói manual đang hoạt động cùng các gói legacy. Không đổi đơn/QR lịch sử.
- Đã đặt `LUNAKEY_ENABLED=0` và `LUNAKEY_WORKER_ENABLED=0` trong backend/.env local. Không đổi key/secret nguồn mới hoặc khóa mã hóa.
- Danh mục local hiện có 4 gói Netflix cũ. Chưa gọi API có credential, chưa đồng bộ/mở bán gói Locket thực tế và chưa deploy lên máy chủ production. Restart tiến trình backend đang chạy sau khi cập nhật env/source theo quy trình vận hành của môi trường đó.
