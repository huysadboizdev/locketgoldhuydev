# Đề xuất popup chào mừng, sự kiện và mã giảm giá sau đăng nhập

Trạng thái: kế hoạch để người dùng duyệt; chưa sửa code, chưa lưu/bật cấu hình admin. Người dùng đã chốt tần suất: mỗi lần đăng nhập thật hiện một lần, không lặp khi F5, chuyển trang hoặc refresh token. Đăng xuất rồi đăng nhập lại được tính là lượt mới.

## Hiện trạng đã đối chiếu source

- AdminSystem.tsx có form popup, lịch, đối tượng, đường dẫn, phiên bản và xem thử. Cấu hình local đọc qua API hiện enabled=false, version=1, audience=all, display_mode=every_visit.
- GlobalAnnouncementPopup.tsx hỗ trợ every_visit/once_per_session/once_per_version. Những lựa chọn này chưa tương đương mỗi lần đăng nhập; dấu đã đóng hiện chỉ theo version, chưa theo tài khoản hoặc chiến dịch.
- AnnouncementDialog.tsx dựng thông báo text + icon + liên kết. Chưa có thẻ coupon hay nút dùng ưu đãi.
- Popup lấy useSiteSettings riêng, AppContent cũng lấy settings; nên truyền dữ liệu chung thay vì thêm vòng polling mới.
- Lịch seasonal.py đã có đủ Quốc Khánh, Trung Thu, 20/10, 8/3, Noel, Halloween, Tết Nguyên Đán, tính ngày âm và ưu tiên từ server. Có thể tái sử dụng lịch, không lập lịch lễ bằng đồng hồ trình duyệt.
- Tinh linh đã tự mở lời chào ở dashboard. Cần điều phối cùng popup mới để một lượt đăng nhập không xuất hiện hai lời chào nối tiếp nhau.
- Coupons thuộc luồng mua gói dịch vụ/Pro. Không quảng cáo áp dụng được cho Netflix/Locket key hoặc nạp ví khi các luồng đó chưa hỗ trợ.

## Phương án và đề xuất

1. Đề xuất: popup tự chọn theo lịch sự kiện, ngày thường có lời chào; admin sửa nội dung, chọn coupon và được ưu tiên thủ công. Ít thao tác vận hành, dùng lại lịch đã có.
2. Chỉ sửa popup thủ công trước từng dịp: ít thay đổi code nhưng dễ quên thay nội dung/mã và không tự quay về lời chào thường ngày.
3. Thông báo mọi lần truy cập/chuyển trang: gần với every_visit hiện có nhưng gây lặp. Không chọn làm mặc định cho luồng chào sau login.

## Hành vi người dùng

Đăng nhập password hoặc Google thành công → chờ phản hồi đăng nhập hoàn tất → nhận một popup phù hợp. Chỉ xét người dùng thông thường ở dashboard, không tự mở trên admin, trang login hoặc khi đang thanh toán/QR, xem chi tiết đơn hay một hộp thoại khác. Người dùng đang ở luồng thanh toán được hoãn thông báo tới điểm phù hợp, không cắt thao tác.

- Ngày thường: “Chào {tên}, mừng bạn quay lại!” và nội dung admin cấu hình. CTA vào danh mục hoặc mở hướng dẫn theo lựa chọn của khách.
- Đang trong khoảng sự kiện: lời chào + tiêu đề/nội dung và minh họa đúng dịp. Nếu nhiều sự kiện trùng, dùng quy tắc ưu tiên giống lịch server; admin có thể chọn thông báo ưu tiên riêng.
- Coupon được chọn và còn điều kiện phù hợp: thêm thẻ mã, mức giảm, hạn và phạm vi áp dụng lấy từ dữ liệu coupon; nút “Sao chép mã” và “Dùng ưu đãi”. Không viết cứng phần trăm/giá riêng trong dữ liệu hiển thị.
- Không có coupon: lời chào/sự kiện vẫn hiện; bỏ thẻ và CTA khuyến mãi.
- Coupon tắt/hết hạn/hết tổng lượt/khách hết lượt hoặc không còn gói đang bán phù hợp: không quảng cáo khách chắc chắn được giảm. Theo mặc định bỏ thẻ ưu đãi và dùng nội dung sự kiện dự phòng; có thể cấu hình chiến dịch chỉ hiện khi coupon hợp lệ.
- Khách có thể đóng hoặc chọn “Để sau”; không ép mua, không tự tạo đơn/QR/trừ Coin/giữ lượt dùng mã.

Lời chào gợi ý không tự công bố coupon: ngày thường “Chúc bạn một ngày vui vẻ”; Quốc Khánh “Tự hào Việt Nam”; Trung Thu “Trung thu đoàn viên”; 20/10 và 8/3 là lời chúc chung, không suy đoán giới tính; Noel “Giáng sinh an lành”; Halloween “Halloween vui vẻ”; Tết “Chúc mừng năm mới”. Admin sửa được nội dung từng dịp.

## Khi bấm Dùng ưu đãi

Chuyển đến danh mục Pro/gói dịch vụ phù hợp. Một gói đủ điều kiện có thể được chọn sẵn; nhiều gói thì khách chọn. Truyền mã đã chọn trong ngữ cảnh tài khoản/chiến dịch, không tạo đơn ở popup. Trước thanh toán, server kiểm tra lại mã theo đúng gói và hiển thị giá thực trả trong bước xem lại đơn. Nếu mã hết lượt trong lúc khách lựa chọn, báo rõ và yêu cầu xem lại giá, không tiếp tục với báo giá cũ.

Nút sao chép độc lập; nếu clipboard lỗi thì mã vẫn chọn/copy thủ công được. Hết hạn ưu đãi khi popup đang mở thì cập nhật thẻ và hành động, không giữ lời quảng cáo lỗi thời.

## Admin thao tác trong mục Popup hiện tại

Chia các khối cấu hình trong cùng trang:

1. Bật/tắt chung và tần suất sau đăng nhập. Admin được xem trạng thái “đang chờ”, “đang hiệu lực”, “hết hạn” và nguyên nhân popup không hiện.
2. Lời chào ngày thường: bật/tắt, tiêu đề, nội dung, icon, CTA; hỗ trợ {tên} dưới dạng text an toàn, có tên thay thế nếu trống.
3. Các dịp lễ: bảy mẫu gắn với engine lịch hiện có; từng mẫu có bật/tắt, nội dung, coupon tùy chọn, điều kiện fallback. Thời gian kế thừa lịch sự kiện hiện có; chiến dịch thủ công dùng lịch riêng và mức ưu tiên rõ.
4. Coupon: chọn từ mã admin đã tạo, tìm bằng code; hiện loại giảm, điều kiện, hạn và gói áp dụng; nút mở quản lý coupon. Không nhân bản chính sách giảm giá trong popup.
5. Xem thử: ngày thường/từng dịp, tài khoản có/không đủ điều kiện, điện thoại/desktop, sáng/tối. Preview không đánh dấu đã xem và không tiêu lượt coupon.

Giữ các trường cấu hình popup cũ bằng chuyển đổi tương thích. Không tự bật dữ liệu đang tắt, không xóa nội dung cũ. Bản sửa nội dung có revision để chiến dịch mới được nhận diện; không dựa chỉ vào nút +1 Version thủ công. Coupon của dịp năm trước không tự sống lại vào năm sau.

## Cấu trúc kỹ thuật dự kiến

- backend/locket/site_settings.py: chuẩn hóa/validate cấu hình chào, mẫu sự kiện, lựa chọn coupon và revision; giữ tương thích popup cũ.
- backend/locket/seasonal.py: tái sử dụng ngày sự kiện/priority, không đổi thuật toán lịch. Trang trí/theme chọn thủ công không tự công bố khuyến mãi ngoài lịch.
- backend/locket/coupon_service.py: dùng lại điều kiện, chỉ đọc khi xét thông báo, không sweep/reserve/redeem trong endpoint đọc lời chào.
- Module backend riêng `login_notices.py`: chọn đúng thông báo và dữ liệu coupon tối thiểu theo tài khoản hiện tại; không trả lịch sử khách khác hay thông tin riêng của coupon.
- API đăng nhập có xác thực, ví dụ GET /api/me/login-notice: lấy thông báo được phép cho người đang đăng nhập. Server là nơi quyết định lịch, quyền hưởng và tình trạng coupon. Response có notice_id/revision, lời chào, loại sự kiện, coupon summary, CTA/phạm vi và thời điểm chuyển tiếp.
- frontend/src/context/AuthContext.tsx: nhận diện login thật/password/Google, logout và khôi phục phiên. Không coi refresh token/F5 là login mới.
- `features/loginNotice/`: chọn thời điểm hiện, lưu dấu đã xem theo user + login session + welcome slot; chỉ lưu metadata không nhạy cảm. Notice/revision dùng để xác định nội dung, không cho lặp lời chào trong cùng lượt login khi admin sửa mẫu. Không đồng bộ lịch sử đã xem xuyên thiết bị ở giai đoạn đầu.
- GlobalAnnouncementPopup.tsx + AnnouncementDialog.tsx: dùng dữ liệu settings chung, thẻ coupon và bố cục responsive/light/dark; phối hợp OverlayContext.
- GuideCompanion.tsx: popup chào mới thay lời chào tự động ở dashboard; tinh linh vẫn có nút mở thủ công và hướng dẫn theo yêu cầu. Đóng popup không tự bật tiếp hộp chào khác.
- AdminSystem.tsx: ghép form theo khối; nên tách form popup ra file riêng do trang hiện đã lớn. Bổ sung types/api/adminEndpoints tương ứng.

Tần suất đã chốt: một lần mỗi login thật. Khóa đã xem luôn có user_id để đổi tài khoản không bị ảnh hưởng bởi người trước. Đổi chiến dịch/revision không tự phát lại lời chào trong lượt login đã xem, và không chen vào thanh toán; nội dung mới được chọn cho lượt đăng nhập tiếp theo. Khôi phục phiên ghi nhớ/F5 giữ dấu đã xem; không tạo lượt login mới từ refresh token.

## Thứ tự triển khai và nghiệm thu

1. Theo tần suất đã chốt, xác định schema và fallback; viết test chọn lời chào/ngày lễ/coupon trước.
2. Thêm API đọc thông báo và form admin/preview; kiểm thử dữ liệu cũ, quyền admin và payload.
3. Thêm phát hiện login thật + điều phối popup/tinh linh; kiểm tra đăng nhập, nhớ phiên, F5, đổi tài khoản và logout/login lại.
4. Gắn coupon vào CTA của luồng Pro và validate lại trước review; kiểm tra mã tắt/hết hạn/hết lượt, giới hạn từng khách/gói, làm tròn tiền và thay đổi điều kiện sau preview.
5. Kiểm thử múi giờ server, ngày âm Tết/Trung Thu, trùng lịch, override, thời điểm bắt đầu/kết thúc và chiến dịch qua năm mới.
6. Browser QA Chromium/WebKit: 320/390/768/1536px, landscape, sáng/tối, Tab/Escape, nội dung dài, cuộn, giảm chuyển động và clipboard lỗi. Popup không xuất hiện trong admin/QR/review/chi tiết đơn hoặc đè tinh linh.
7. Chạy frontend tests/build và backend isolated suite; bàn giao local để admin xem thử trước khi tự lưu/bật chiến dịch thật. Không tạo sẵn mã/giá hoặc xuất bản hosting trong bước lập kế hoạch.
