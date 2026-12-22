# Locket Gold Pro 6 in 1

## Đổi tên và thêm Meitu VIP — 22/12/2026

- Tên hiển thị thống nhất là **Locket Gold Pro 6 in 1**. Danh sách app đi kèm hỗ trợ Spotify, YouTube, SoundCloud, Wink và **Meitu VIP** với icon SVG nội bộ.
- Khi backend khởi động, các gói Pro cũ có tên **4in1 / 4 in 1** được đổi sang **6 in 1**, giữ phần thời hạn trong tên và thêm dòng **Tặng Meitu VIP** nếu chưa có Meitu. Chạy lại không thêm trùng. Không đổi giá, thời hạn, slug hoặc snapshot đơn đã đặt.
- Gói admin đặt tên riêng không tự thêm quà. Với gói mới, nhập dòng **Tặng Meitu VIP** trong quyền lợi để hiện icon và nhãn **FREE**. Gói thưởng referral cũ đang khóa quyền lợi được giữ để không làm lỗi khởi động hoặc sửa cam kết cũ.
- Cần triển khai backend và frontend rồi khởi động lại backend để cập nhật danh mục đang dùng.

## Gói dùng thử 5.000đ — 10/12/2026

- Chính sách áp dụng tự động cho gói `manual_locket_pro`, dịch vụ Locket, giá gốc **5.000đ**; không phụ thuộc tên/slug hay thời hạn gói. Admin tiếp tục quản lý thời hạn, quyền lợi và trạng thái mở bán như hiện tại.
- Mỗi tài khoản website chỉ được nhận/mua dùng thử **một lần duy nhất**, dù miễn phí hay trả phí. Lịch sử được lưu trong `pro_trial_claims`; hủy/hoàn tiền sau khi đã nhận hoặc thanh toán không khôi phục quyền dùng thử. Các đơn Pro lịch sử có snapshot giá gốc 5.000đ đã thanh toán cũng được tính khi migration chạy.
- Hai suất miễn phí dùng chung cho toàn bộ gói thử Pro, làm mới **00:00 giờ Việt Nam (UTC+7)**, không cộng dồn. Mở trang/xem giá không giữ suất. Xác nhận nhận miễn phí và tạo đơn thành công mới tính suất.
- Sau khi đủ hai suất, tài khoản chưa dùng thử được mua giá 5.000đ qua Coin/VietQR. Gói thử không cộng thêm coupon. Giá, loại miễn phí/trả phí và ngày được ràng buộc trong bước xác nhận của server; hết suất trong lúc xem thì khách phải kiểm tra và xác nhận lại giá.
- Đơn miễn phí có snapshot tổng 0đ và nhãn riêng. Hệ thống dùng giao dịch tạo đơn Coin với ghi nợ 0, không tạo QR ngân hàng 0đ; admin bàn giao thủ công như Pro thường.
- QR chưa trả tiền chỉ chặn tạm trong thời gian hiệu lực, chưa mất quyền dùng thử. QR hết hạn/hủy được đăng ký lại; cả API tạo lại QR và xác nhận tiền đều kiểm tra quyền dưới khóa ghi SQLite. Tiền đến QR cũ sau khi đã dùng một lượt khác được giữ ở `review_needed` để đối soát, không cấp lượt thứ hai.
- Nếu QR đã được thay thế qua một hoặc nhiều lần gia hạn, giao dịch đến QR tổ tiên được giữ cùng mã giao dịch ngân hàng ở `review_needed`; không thanh toán thay QR mới hoặc cấp thêm lượt. Webhook lặp của cùng giao dịch chỉ xác nhận đã tiếp nhận, không thay đổi đơn hay số dư lần nữa.
- Thẻ gói giữ giá gốc 5.000đ và nút Dùng thử ngay, không tải/hiện hạn mức hoặc điều kiện dài trong danh mục. Khi khách bấm gói, hộp chi tiết mới kiểm tra và thông báo còn suất/hết suất/đã dùng thử; bước thanh toán tiếp tục xác nhận đúng giá. Lịch sử và Admin phân biệt đơn miễn phí/trả phí; Admin có bộ đếm suất trong ngày.
- Pop-up thông báo hiện có và lời chào/menu tinh linh có mục dùng thử miễn phí khi tài khoản đủ điều kiện và có gói thử đang mở bán/còn hàng. Tinh linh có dấu báo số suất; số suất 2/2 hoặc 1/2 lấy từ server, tự ẩn khi hết suất, đã dùng thử hoặc đang chờ thanh toán. Một lần tải trạng thái ở cấp ứng dụng được chia sẻ cho các nơi thông báo, cập nhật mỗi 30 giây/khi quay lại cửa sổ và lúc đổi ngày; tạm ngừng quảng bá trong luồng thanh toán. Nút Xem gói dùng thử chỉ mở danh mục Pro, không giữ suất hay tạo đơn. Giữ quy tắc bật/tắt, đối tượng, tạm ẩn và ưu tiên hộp thoại của các thông báo hiện có.
- Chống trùng thêm theo username và link hồ sơ tương ứng. Link chia sẻ `locket.camera/links/...` chỉ so được chính token đó; không suy ra UID hoặc đảm bảo nhận ra mọi tài khoản Locket đổi username/link. Giới hạn tài khoản website được thực thi độc lập ở backend.
- Migration thêm cột và bảng lịch sử, không đổi giá/thời hạn gói, không xóa đơn cũ. Sao lưu database trước khi triển khai; thay đổi source local chưa tự triển khai production.
- Xác minh local: 22 test chính sách dùng thử và 68 test review thanh toán đạt (90 test); toàn bộ 406 test frontend đạt; production build đạt, còn cảnh báo kích thước chunk >500 kB hiện có. Rà soát độc lập đã kiểm tra và xác nhận bản sửa luồng tạo lại QR. Có kiểm tra 5 yêu cầu nhận đồng thời, mốc 00:00 và trường hợp chờ khóa ghi qua nửa đêm. Các test dùng database tạm và fixture, không mua/kích hoạt thật.
- Sau bổ sung thông báo: 23 test dùng thử backend và toàn bộ 415 test frontend đạt; build đạt. Có kiểm tra số suất thực tế, ẩn ưu đãi không còn áp dụng, ghép vào pop-up hiện có, hiển thị trong tinh linh và điều hướng tới Pro.

Module admin xử lý thủ công. Module không tạo sẵn gói, giá, thời hạn, quyền lợi, quà tặng hoặc nội dung giảm giá. Shop tự nhập và mở bán từng gói trong Admin.

## Tạo gói

1. Mở Admin → Gói dịch vụ → Thêm gói mới.
2. Trong ô **Dịch vụ** ở đầu form, chọn **Locket Gold Pro 6 in 1**. Nguồn kích hoạt và luồng thủ công được chọn/khóa tự động.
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

## Thẻ gói Pro dạng danh sách — 08/12/2026

Thẻ Pro ở danh mục hiển thị toàn bộ quyền lợi, tách các app đi kèm thành khung quà tặng với icon SVG nội bộ cho Spotify, YouTube, SoundCloud, Wink và Meitu. Dữ liệu vẫn là từng dòng quyền lợi admin nhập; ngoài lần nâng cấp gói 4in1 nêu trên, giao diện không tự thêm ứng dụng, giá, mức giảm, quà hoặc thời hạn mới. Các dòng Tặng/miễn phí hiển thị FREE, tên app đơn thuần chỉ ghi Kèm theo. Nội dung phủ định/ghi chú riêng được giữ như quyền lợi thường. Dòng tiêu đề Quà tặng kèm theo không bị lặp hay tính vào số quyền lợi khi đã có nhóm app.

Gói is_popular được nhấn nền xanh và nhãn Phổ biến nhất; gói khác giữ nền giấy, hỗ trợ nền tối. Trang trí mũ Noel chỉ hiện trong giao diện Christmas. Nút Nâng cấp ngay mở chi tiết gói đang có; khách vẫn phải chọn gói và xác nhận thanh toán như cũ. Chi tiết dùng chung danh sách app/quyền lợi; gói key API và các nguồn khác giữ thẻ hiện tại.

Không sửa database hoặc cấu hình gói thật trong lần đổi giao diện. Muốn gói 1 năm được nhấn nền xanh, admin đánh dấu Nổi bật cho chính gói đó. Không tự đánh dấu dựa vào thời hạn hoặc vị trí thẻ.

Xác minh: toàn bộ frontend 399 tests đạt; sau chỉnh số đếm quyền lợi, 40 tests liên quan đạt; TypeScript/Vite build cuối thành công. Chromium/WebKit đạt 24 trường hợp catalog/chi tiết, 320/390/768/812/1536px, sáng/tối/ngang, không tràn khung hoặc lỗi runtime; kiểm tra hàng giá không lệch do nhãn gói nổi bật. Báo cáo và ảnh cuối: `C:/Users/Admin/AppData/Local/Temp/pro-catalog-ble84a`. Thay đổi này mới ở source/local, chưa push lên Git trong lượt làm giao diện.

### Gia cố bố cục và khả năng đọc

Lưới Pro dùng chiều rộng thực của vùng chứa thay vì ép hai cột theo viewport khi tablet còn sidebar. Chiều rộng tối thiểu thẻ là 18.75rem, giảm cột khi cần; chữ dùng rem, nhãn FREE tăng tương phản, header/giá/nút gói được căn đồng đều. Header Dashboard có thể xuống hàng khi chữ lớn để không đẩy nội dung ra ngang.

Đã tái hiện trường hợp nội dung tên/mô tả dài và chữ 200% làm nút đóng chi tiết nằm ngoài màn hình. Tên và mô tả chuyển vào vùng cuộn; thanh đóng và footer chọn gói không co, có đệm riêng khi màn hình thấp. Kiểm tra cả vị trí và hit-test của nút, không chỉ kích thước hộp thoại.

Tinh linh ở trang chọn Pro thu gọn thành nút icon 56px để ít che nội dung app. Nút giữ tên truy cập, thao tác mở/đóng hướng dẫn và luồng hướng dẫn cũ.

Xác minh lần gia cố cuối: toàn bộ 399 frontend tests đạt, build cuối thành công; 24 trường hợp thường + 24 trường hợp mô tả dài/chữ 200% trên Chromium/WebKit đều đạt, không tràn ngang/lỗi runtime, nút đóng/chọn gói còn thao tác được và vùng cuộn đủ chỗ. Có kiểm tra kích thước nút tinh linh và mở/đóng hướng dẫn. Ảnh thường: `C:/Users/Admin/AppData/Local/Temp/pro-catalog-m2CHup`; ảnh stress: `C:/Users/Admin/AppData/Local/Temp/pro-catalog-wlcd4v`. Không thay giá, dữ liệu gói hoặc luồng thanh toán; thay đổi vẫn ở source/local.

## Tách riêng danh mục Pro — 09/12/2026

Mục sidebar/mobile **Locket Gold Pro 6 in 1**, nút **Kích hoạt mới** và đường dẫn cũ `/dashboard?tab=wizard` luôn mở wizard với phạm vi `pro`. Điều hướng mới dùng `/dashboard?tab=wizard&service=pro`. Chỉ hiện gói có `activation_provider=manual_locket_pro`; không còn bộ lọc Tất cả/Gold thường hoặc tải cửa hàng key trong mục Pro. Gold API vẫn bán trong mục **Locket Gold**, giá và đồng bộ giữ nguyên.

Đã tái hiện 5 lỗi hồi quy trước sửa; sau sửa toàn bộ 403 frontend tests và build đạt. Chromium/WebKit kiểm tra chuyển Gold → Pro bằng menu desktop/mobile, mở trực tiếp URL cũ, fixture có cả gói thường và gói Pro; 24 trường hợp giao diện sáng/tối/ngang đạt, không lỗi runtime hoặc tràn ngang. Ảnh và kết quả: `C:/Users/Admin/AppData/Local/Temp/pro-catalog-boRSST`. Không đổi database, giá hay luồng thanh toán. Thay đổi đang ở local, chưa push.

## Thu gọn thẻ so sánh Pro — 09/12/2026

Thẻ catalog giảm khoảng trống, kích thước icon/tiêu đề/giá và khoảng cách quyền lợi. Nhóm app chuyển thành lưới 2 cột khi chiều rộng thực của nội dung thẻ từ 20rem, trở lại 1 cột ở thẻ hẹp. Nhãn FREE không xuống dòng, cột icon/nhãn tăng theo cỡ chữ. Vẫn hiện toàn bộ nội dung admin và giữ nút tối thiểu 44px; không dùng chiều cao cố định, cắt nội dung hoặc thu nhỏ bằng transform. Chi tiết gói giữ bố cục đọc đầy đủ.

Đã tái hiện chiều cao thẻ cũ khoảng 810px và nút ngoài khung desktop. Sau thu gọn, fixture tiêu chuẩn có đủ 5 quyền lợi + 4 app hiển thị trọn thẻ/nút ở 1536×960 và 1904×926. Nội dung dài, màn hình thấp hoặc chữ 200% vẫn cuộn tự nhiên. 24 tests liên quan và production build đạt; 32 trường hợp thường + 32 trường hợp stress trên Chromium/WebKit đạt, không tràn ngang/lỗi runtime hoặc mất nút popup. Ảnh thường: `C:/Users/Admin/AppData/Local/Temp/pro-catalog-fYZ1Tb`; ảnh stress: `C:/Users/Admin/AppData/Local/Temp/pro-catalog-VFu0xP`. Đây là đổi CSS thẻ local, chưa push, không sửa giá hoặc thanh toán.

## Responsive và cảm ứng — 09/12/2026

Mở rộng kiểm tra bằng `node scripts/pro_catalog_check.cjs --responsive` và thêm `--stress` cho chữ 200%/nội dung dài. Ma trận có 19 cấu hình kích thước 320–1904px, Chromium/WebKit, cảm ứng và DPR 2 cho điện thoại/tablet, sáng/tối, dọc/ngang; mỗi lượt gồm catalog và popup chi tiết.

Kiểm tra đã tái hiện và sửa hai vấn đề: header sticky chiếm 285px ở điện thoại 320px/chữ 200% làm che thao tác chạm; popup 568×320/chữ 200% chỉ còn 24px vùng đọc. Header Dashboard cuộn theo trang khi rộng dưới 768px hoặc cao không quá 500px, giữ điều hướng dưới. Popup cao không quá 400px xếp hai nút footer cạnh nhau, nút đóng 44px, chừa lại vùng cuộn nội dung. Không ẩn quyền lợi hoặc thay đổi giá/thanh toán.

Xác minh cuối: 403 frontend tests đạt, build thành công; 76 trường hợp responsive thường + 76 trường hợp stress đều đạt, không lỗi runtime/tràn ngang, thao tác chạm nâng cấp mở popup được, nút đóng/chọn gói có vùng bấm ít nhất 44px. Đây là kiểm tra trình duyệt mô phỏng, không phải thử trên máy vật lý. Báo cáo/ảnh thường: `C:/Users/Admin/AppData/Local/Temp/pro-catalog-BZRwZU`; stress: `C:/Users/Admin/AppData/Local/Temp/pro-catalog-I7Q3Ql`. Thay đổi ở local, chưa push.

## Sửa icon tràn khung — 09/12/2026

So sánh cùng dữ liệu gói cho thấy local và production có cùng màu/vị trí khung. Đã tái hiện lỗi độc lập: khung app 24×24px nhưng SVG có kích thước 24×30px do intrinsic height kết hợp implicit grid row. SVG tràn 6px và chạm nhãn FREE.

Khung app chuyển sang inline-flex, SVG dùng width/height 100% theo kích thước cố định của khung. Không đổi màu gói nổi bật, cờ is_popular, icon Locket, giá hoặc dữ liệu gói. Thêm phép đo SVG phải khớp cả vị trí và kích thước khung vào browser regression; thêm chế độ `--all-popular` để tái hiện cấu hình cả ba gói nổi bật trên VPS.

Xác minh: test mới thất bại trước sửa; sau sửa 32 ca với cả ba gói xanh + 32 ca chữ 200%/nội dung dài trên Chromium/WebKit đạt, SVG không tràn. Toàn bộ 403 frontend tests và build đạt. Artifact thường: `C:/Users/Admin/AppData/Local/Temp/pro-catalog-WpOoSz`; stress: `C:/Users/Admin/AppData/Local/Temp/pro-catalog-0yySGO`.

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
