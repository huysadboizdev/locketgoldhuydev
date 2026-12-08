# Giao diện dịp lễ

## Rà soát nút và hiệu ứng ngày 08/12/2026

- Đồng bộ control trên header tối thiểu 44px, hai CTA mỗi cụm cao 52px, cùng bán kính 12px. Màu, bóng và trạng thái hover/focus/nhấn/disabled lấy theo bộ lễ hội; giữ vai trò nút chính/phụ rõ ràng.
- Bổ sung tuyết Noel, hoa cho 8/3–20/10–Tết, sao/đèn lồng Trung Thu, sao Quốc Khánh và ma nhỏ Halloween. CSS transform/opacity, 28 phần tử desktop và 14 mobile, không có bộ đếm JavaScript theo từng khung hình.
- Lớp hiệu ứng không nhận thao tác, dừng khi tab ẩn và không được gắn vào DOM khi tắt, giảm chuyển động hoặc đang mở thanh toán/chi tiết đơn.
- Sửa lỗi dialog tạo qua portal mất màu lễ hội; portal nhận lại bộ màu đang giữ của provider. Không đổi ảnh QR hoặc nền quét mã.
- Sửa nút bật hiệu ứng không có tác dụng khi admin đã tắt: hiển thị lý do và vô hiệu hóa, không ghi đè lựa chọn trên thiết bị. Nút bật/tắt có trạng thái aria-pressed.
- Bổ sung hồi quy thực tế cho portal và hiệu ứng; chỉnh fixture lựa chọn của hướng dẫn sang div như production để loại cảnh báo button lồng button từ test.
- Kiểm tra: frontend 55 file / 317 test qua, build qua; 112 trường hợp bảy bộ với chuyển động thực và 108 trường hợp dashboard/chi tiết/QR trên Chromium/WebKit, không có lỗi được ghi nhận. Các control đã đo: 44px header, 52px CTA; CSS hiệu ứng thực sự chạy và có phần tử nhìn thấy trong viewport. Vẫn còn cảnh báo act từ một số test cũ và cảnh báo chunk Vite trên 500KB; không phải lỗi JavaScript trên các trang đã kiểm tra.
- Kết quả và ảnh: `C:\Users\Admin\AppData\Local\Temp\locket-seasonal-5LXgdj`, `C:\Users\Admin\AppData\Local\Temp\locket-new-responsive-KrqIua`. Có thể chạy lại kiểm tra hiệu ứng bằng `node scripts/seasonal_ui_check.cjs --motion`.

Triển khai ngày 08/12/2026 từ đề xuất `seasonal-ui-ux-plan.md`.

## Sử dụng

- Mở website local tại http://localhost:3000/. Mặc định tự động theo lịch; tháng 12 hiện bộ Giáng Sinh.
- Trong admin: **Hệ thống → Giao Diện Dịp Lễ**.
- **Tự động theo lịch:** máy chủ chọn một bộ theo giờ Việt Nam. Hết dịp quay về giao diện cơ bản.
- **Chọn thủ công:** chọn một trong bảy bộ. Có thể đặt thời điểm hết hiệu lực theo giờ Việt Nam; để trống thì duy trì đến khi thay đổi. Hết hạn quay về tự động.
- **Tắt lễ hội:** giữ giao diện cơ bản và bảo toàn lịch đã cấu hình.
- Mỗi dịp có bật/tắt riêng, số ngày trước/sau ngày lễ, mức ưu tiên và lời chúc. Số ưu tiên lớn hơn thắng khi trùng lịch; bằng nhau theo thứ tự danh sách cố định.
- Các thẻ mẫu, nút máy tính/điện thoại/sáng/tối chỉ điều khiển bản xem trước. **Lưu và áp dụng** mới thay đổi website. **Khôi phục bản đã lưu** bỏ bản nháp.
- Thông tin đang áp dụng tự làm mới ở mốc chuyển dịp, mỗi 10 giây khi tab hiển thị và khi quay lại tab; bản nháp chưa lưu được giữ lại.

## Bảy bộ và hình ảnh

Quốc Khánh, Trung Thu, Ngày Phụ nữ Việt Nam 20/10, Quốc tế Phụ nữ 8/3, Giáng Sinh, Halloween và Tết Nguyên Đán.

Mỗi bộ có màu sáng/tối, lời giới thiệu trang chủ, thiệp minh họa điện thoại và nhân vật ôm tim với trang phục riêng, icon trang trí, dây treo và điểm sáng chuyển động nhẹ. Toàn bộ 14 tài nguyên là SVG gốc, chỉnh sửa được, tổng khoảng 63KB chưa nén. Mỗi trang khách chỉ tham chiếu tài nguyên của bộ đang dùng. Lưới xem trước admin có thể tải các bộ khác để quản trị viên lựa chọn.

Tài nguyên: `frontend/public/seasonal/`. Có thể dựng lại bằng `.venv/Scripts/python.exe scripts/build_seasonal_art.py`. Không cần khóa tạo ảnh hoặc dịch vụ ảnh bên ngoài. Phong cách là minh họa sticker vector, không phải ảnh 3D raster của trang tham khảo.

Trang chủ thể hiện rõ; dashboard dùng banner gọn, màu nền và thẻ dịch vụ. Admin giữ nền trung tính. Chế độ sáng/tối độc lập. Khách có thể tắt hiệu ứng, tùy chọn được lưu trên thiết bị; tùy chọn giảm chuyển động của thiết bị được tôn trọng. Chuyển động dừng khi tab bị ẩn.

## Lịch

Múi giờ máy chủ `Asia/Ho_Chi_Minh` (UTC+7), không phụ thuộc múi giờ hay đồng hồ của thiết bị khách. API trả thời gian máy chủ và mốc chuyển tiếp để frontend đặt bộ đếm tương đối.

- Quốc Khánh: 26/8 đến hết 3/9.
- 20/10: 14/10 đến hết 21/10.
- 8/3: 1/3 đến hết 9/3.
- Noel: 1/12 đến hết 26/12.
- Halloween: 20/10 đến hết 1/11; mặc định nhường 20/10 đến hết 21/10.
- Trung Thu: 10 ngày trước rằm tháng Tám âm lịch đến hết ngày sau rằm.
- Tết: 14 ngày trước mùng Một đến hết mùng Bảy.

Ngày kết thúc trả từ API là mốc không bao gồm: ví dụ hết 21/10 tương ứng 00:00 ngày 22/10. Lịch âm Việt Nam dựa trên phương pháp thiên văn của Hồ Ngọc Đức với UTC+7, có kiểm tra trường hợp lệch ngày so với lịch Trung Quốc và năm có tháng nhuận; hỗ trợ 1900–2099. Nguồn phương pháp: https://www.xemamlich.uhm.vn/calrules.html.

## Bảo toàn giao dịch

Các thay đổi chỉ thuộc lớp trình bày và cài đặt lễ hội. Giá, tồn kho, đồng bộ nhà cung cấp, Coin/VietQR, hàng đợi thủ công sau thanh toán và lịch sử đơn thống nhất tiếp tục dùng nghiệp vụ hiện có.

Khi đang mở xác nhận mua, QR hoặc chi tiết đơn, provider giữ bộ màu đang dùng. Lịch chuyển dịp không dựng lại form hoặc xóa trạng thái giao dịch. Đóng các lượt thanh toán/chi tiết đang mở sẽ áp dụng bộ mới. Hình trang trí không chặn thao tác, mã QR không được đổi màu hay phủ hình.

## Hợp đồng kỹ thuật

- `GET /api/site/settings`: thêm `seasonal`, giữ nguyên các trường cũ.
- `GET /api/admin/seasonal`, `PUT /api/admin/seasonal`: xác thực admin theo cơ chế hiện có.
- PUT chỉ nhận `{mode,manual_theme,override_until,effects,events}`; event chỉ có `{id,enabled,days_before,days_after,priority,greeting}`. Không gửi ngược các trường tính toán.
- `active_theme`, `active_until`, `next_transition_at`, `server_now`, `timezone`, `upcoming` và ngày của từng event là trường chỉ đọc. `occurrences` cho phép admin tính lại lịch bản nháp, kể cả khi kéo dài một dịp vừa hết.
- Tên giao diện cơ bản `gold/aurora/sunset/mono` và chế độ `light/dark` giữ hợp đồng cũ; lễ hội là lớp riêng.
- CSS lễ hội nạp sau CSS cơ bản; bản xem trước có chế độ riêng để mẫu sáng không bị chế độ tối của admin ghi đè.
- Cấu hình lưu trong cơ chế site settings hiện có; không cần migration DB hoặc thay `.env`.

## Kiểm tra

Backend chạy mỗi module trong tiến trình riêng:

```powershell
cd backend
$env:PYTHON_DOTENV_DISABLED='1'
../.venv/Scripts/python.exe -u run_tests_isolated.py
```

Frontend:

```powershell
cd frontend
npm.cmd test -- --reporter=dot
npm.cmd run build
```

Browser với Playwright được cài sẵn (đặt `PLAYWRIGHT_MODULE` nếu không có module trong dự án):

```powershell
node scripts/seasonal_ui_check.cjs
$env:SEASONAL_TEST_THEME='christmas'
node scripts/new_modules_responsive_check.cjs
```

Các script browser chặn tất cả API bằng dữ liệu giả, chặn API mua/chi tiền và tài nguyên bên ngoài. Ảnh chụp và `results.json` lưu vào thư mục riêng dưới TEMP. Kiểm tra tự động không thay thế kiểm tra trên mọi điện thoại vật lý.

Phạm vi phát hành hiện tại: source và môi trường local. Chưa đẩy lên hosting production.

Kết quả ngày 08/12/2026: frontend 54 file / 310 test qua; backend cả 40 module qua trong tiến trình riêng; build TypeScript/Vite qua. Browser: 112 trường hợp bảy bộ/sáng-tối/xem trước admin và 108 trường hợp dashboard/đơn/QR với Noel, tổng 220, không ghi nhận lỗi JavaScript, ảnh thiếu hoặc tràn ngang. Đã xem ảnh trang chủ desktop/mobile, Trung Thu tối, mẫu sáng bên trong admin tối và chi tiết QR 320px.

Ảnh và kết quả của lượt kiểm tra: `C:\Users\Admin\AppData\Local\Temp\locket-seasonal-rqHp4L` và `C:\Users\Admin\AppData\Local\Temp\locket-new-responsive-1qm4Q8`. Bộ kiểm tra không đo LCP/CLS trên mạng thực tế hay thay thế thiết bị vật lý. Vite vẫn cảnh báo chunk chính trên 500KB; build không bị chặn.
