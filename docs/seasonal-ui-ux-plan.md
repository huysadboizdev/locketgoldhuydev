# Đề xuất UI/UX theo dịp lễ — Locket Gold Huy Dev

Ngày đề xuất: 07/12/2026. Đã triển khai trong source/local ngày 08/12/2026; xem hướng dẫn trong `seasonal-ui-ux.md`. Các phần dưới lưu lại thiết kế đã thống nhất.

## 1. Phạm vi và quyết định đã có

- Thiết kế bảy bộ: Quốc Khánh 2/9, Trung Thu, 20/10, 8/3, Noel, Halloween, Tết Nguyên Đán.
- Người dùng đã chọn: tự động theo lịch, admin có thể điều chỉnh.
- Lấy cảm hứng từ https://locketdvk.xyz/, đã xem bản desktop 1440px và mobile 390px. Tại thời điểm khảo sát, trang dùng Noel: nền kem, viền đậm, bóng lệch, dây đèn, tuyết, linh vật, thẻ gói màu xanh lá/kem và nút đỏ.
- Sáu bộ ngoài Noel là ý tưởng mới đề xuất cho Huy Dev, chưa được quan sát trên trang tham khảo.
- Giữ thương hiệu, nội dung dịch vụ và cấu trúc điều hướng của Huy Dev. Giá, quyền lợi, khuyến mãi chỉ lấy từ dữ liệu hiện có hoặc nội dung admin thực sự cấu hình.
- Luồng đồng bộ giá API, mua key, thanh toán Coin/VietQR, trạng thái đơn, hàng đợi xử lý thủ công sau thanh toán giữ nguyên nghiệp vụ.

## 2. So sánh hướng thiết kế

| Hướng | Lợi ích | Hạn chế |
| --- | --- | --- |
| Bảy bộ đồng bộ trên một hệ thống giao diện — đề xuất | Mỗi dịp có màu, hình chủ đạo và trang trí riêng; người dùng vẫn quen vị trí thao tác; dễ bảo trì | Cần chuẩn hóa màu và thành phần trước khi vẽ đủ bảy bộ |
| Chỉ đổi banner và vài họa tiết | Khối lượng nhỏ, ít ảnh hưởng trang hiện tại | Cảm giác lễ hội chưa rõ, khó đạt mức hoàn thiện của tham khảo |
| Bảy bố cục riêng hoàn toàn | Khác biệt mạnh giữa từng dịp | Khối lượng lớn, nhiều kiểm thử, thao tác mua hàng dễ thiếu nhất quán |

Hướng đề xuất: minh họa vui tươi và màu sắc có chủ đích như tham khảo, kết hợp thẻ bo góc và độ thoáng hiện tại của Huy Dev. Tập trung chất lượng vào hình chủ đạo, phân cấp chữ và khoảng cách; tránh phủ hình trang trí lên mọi khoảng trống.

## 3. Bảy bộ thiết kế

Các màu bên dưới là màu nhận diện ban đầu, không mặc định dùng làm màu chữ. Từng cặp chữ/nền cần kiểm tra tương phản ở cả sáng và tối.

| Bộ | Màu chủ đạo dự kiến | Hình và bố cục đặc trưng | Chuyển động |
| --- | --- | --- | --- |
| Quốc Khánh | Đỏ #B91C1C, vàng #F5C542, kem #FFF8E7 | Ngôi sao, dải cờ nhỏ phía trên, khung chúc mừng 2/9; phần giới thiệu trang trọng, thoáng | Một đợt ánh sao ngắn tại đầu trang; không nhấp nháy liên tục |
| Trung Thu | Chàm #25345B, hổ phách #E9A93B, kem #FFF3D2 | Trăng tròn sau hình điện thoại, thỏ ngọc, mây giấy và đèn lồng ở hai mép | Đèn lồng đung đưa nhẹ; mobile dùng bản tĩnh hoặc rất ít chuyển động |
| 20/10 | Hồng đào #E89B92, rượu vang #8B3853, ngà #FFF7F2 | Hoa sen/hoa giấy, thiệp cảm ơn, đường nét mềm; thông điệp tôn vinh phụ nữ Việt Nam | Cánh hoa xuất hiện ngắn ở hero, tắt được |
| 8/3 | Tím #7C5CBF, hồng #DB8CB0, trắng tím #FAF5FF | Bó hoa dạng minh họa hiện đại, đường cong và điểm sáng; nhấn vào sự tự tin và kết nối | Hiệu ứng hiện dần nhẹ, không dùng cùng bộ hoa và bố cục 20/10 |
| Noel | Xanh thông #19563D, đỏ #BD2941, kem #FFF6E8 | Dây đèn dưới header, mũ Noel nhỏ cho biểu tượng thương hiệu, thiệp quà và hình chủ đạo mùa đông | Tuyết thưa ở trang chủ; không phủ lên vùng nội dung thanh toán |
| Halloween | Tím than #251B37, cam #F59A38, kem #FFF3DA | Bí ngô, ma dễ thương, mặt trăng và khung cửa; thẻ nội dung tương phản rõ | Bóng ma chuyển động nhẹ cạnh hero, không có hiệu ứng giật mình |
| Tết Nguyên Đán | Đỏ son #B52D27, vàng #E8B64B, ngà #FFF4DD | Hoa mai/đào, mây, thiệp chúc xuân, bao lì xì làm họa tiết; không hàm ý có thưởng nếu chưa cấu hình | Một đợt pháo hoa ngắn khi mở trang chủ; chế độ giảm chuyển động dùng ảnh tĩnh |

Mỗi bộ có một hình chủ đạo riêng phù hợp điện thoại và máy tính, cùng bộ họa tiết phụ. Hình trang trí do dự án tự thiết kế hoặc dùng tài nguyên có quyền sử dụng; không lấy nguyên linh vật hay ảnh khách của trang tham khảo.

## 4. Phạm vi thể hiện trên từng màn hình

### Trang chủ

- Thanh lời chúc ngắn ở đầu trang, có thể ẩn; không làm thay đổi chiều cao liên tục.
- Hero gồm lời giới thiệu, hai hành động hiện có và hình chủ đạo theo dịp. Desktop hai cột, mobile nội dung trước và hình sau.
- Thẻ tính năng, khu vực phản hồi và lời kêu gọi cuối trang dùng màu nền, viền và họa tiết đồng bộ.
- Biểu tượng thương hiệu chỉ thêm phụ kiện nhỏ, vẫn nhận ra Huy Dev.
- Giá hay ưu đãi trong banner phải dùng dữ liệu cấu hình thực tế; không sao chép giá/ưu đãi của web tham khảo.

### Dashboard và chọn dịch vụ

- Giữ vị trí menu Locket Gold, Pro 4 in 1, Netflix, ví và đơn hàng.
- Dùng điểm nhấn theo dịp ở đầu trang, tab đang chọn, nút chính và viền thẻ gói; bề mặt đọc thông tin vẫn thoáng.
- Phân biệt dịch vụ bằng tên, nhãn và thông tin thật; không để màu lễ hội làm người mua hiểu sai gói API hay gói thủ công.
- Lịch sử đơn hàng giữ một bảng và một phân trang; trạng thái không chỉ phân biệt bằng màu.

### Thanh toán và chi tiết đơn

- Giữ nội dung giá, số dư, thời gian còn lại, trạng thái và nút thanh toán rõ ràng.
- QR đặt trên nền trắng, không đổi màu mã, không chèn hình hoặc hiệu ứng vào vùng quét.
- Khi lịch chuyển dịp trong lúc khách đang thanh toán, giữ giao diện của lượt thanh toán đang mở đến khi đóng; không dựng lại form hay làm mất trạng thái.
- Nút nhận key, hướng dẫn kích hoạt và liên hệ admin tiếp tục theo đúng trạng thái nghiệp vụ hiện có.

### Admin

- Thêm mục quản lý giao diện dịp lễ trong phần Hệ thống; tách thành thành phần riêng để tránh làm AdminSystem lớn thêm.
- Bảng giao dịch và hàng đợi công việc dùng nền trung tính để dễ đối soát. Admin chỉ xem giao diện lễ trong khung xem trước.

## 5. Lịch tự động và điều khiển admin

Múi giờ nghiệp vụ: Asia/Ho_Chi_Minh. Máy chủ quyết định lịch, không phụ thuộc đồng hồ hay vị trí của khách.

Các cửa sổ dưới đây là mặc định đề xuất, admin có thể chỉnh:

| Dịp | Bắt đầu | Kết thúc, hết ngày |
| --- | --- | --- |
| Quốc Khánh | 26/8 | 3/9 |
| Trung Thu | 10 ngày trước rằm tháng 8 âm lịch | 1 ngày sau rằm |
| 20/10 | 14/10 | 21/10 |
| 8/3 | 1/3 | 9/3 |
| Noel | 1/12 | 26/12 |
| Halloween | 20/10 | 1/11 |
| Tết | 14 ngày trước mùng 1 tháng Giêng âm lịch | Hết mùng 7 |

- 20/10 và Halloween có trùng lịch có chủ ý: mặc định 20/10 ưu tiên đến hết 21/10; Halloween hiện từ 22/10. Admin thấy cảnh báo chồng lịch và có thể đổi ưu tiên. Mỗi thời điểm chỉ một bộ được áp dụng.
- Trung Thu và Tết tính theo lịch âm Việt Nam; dùng thư viện được kiểm tra và có bộ ngày đối chiếu nhiều năm, kể cả năm có tháng nhuận. Lưu cả khoảng ngày dương đã tính để admin kiểm tra, không cố định một ngày dương cho mọi năm.
- Giao diện quản lý gồm ba chế độ: Tự động / Chọn thủ công / Tắt lễ hội. Ngoài cửa sổ sự kiện trở về giao diện cơ bản.
- Chọn thủ công có thời điểm hết hiệu lực hoặc lựa chọn duy trì đến khi admin đổi; hiển thị rõ để tránh quên bật cả năm.
- Admin có thẻ xem trước bảy bộ, nút xem trước desktop/mobile và sáng/tối, chỉnh khoảng ngày, mức hiệu ứng, lời chúc và phạm vi trang.
- Xem trước chỉ ảnh hưởng phiên admin; cần bấm Lưu/Áp dụng mới thay đổi website. Nội dung mới lưu được tải lại qua cơ chế site settings hiện có.

## 6. Cách ghép với source hiện tại

Hiện có hai khái niệm: ThemeContext quản lý light/dark; backend site_settings có tên giao diện gold/aurora/sunset/mono và layout. Chưa có bằng chứng frontend đang áp dụng toàn bộ các lựa chọn backend đó; cần kiểm tra đường nối trước khi mở rộng.

Đề xuất thêm cấu hình seasonal độc lập, giữ tương thích các trường cũ. Thứ tự áp dụng: giao diện cơ bản → bộ lễ hội đang hiệu lực → biến thể sáng/tối → lựa chọn giảm hiệu ứng của người dùng. Bản tối vẫn giữ nhận diện của dịp, không tự chuyển người dùng sang nền sáng.

Các khu vực dự kiến chỉnh khi triển khai:

- `backend/locket/site_settings.py`: lưu và kiểm tra cấu hình lễ hội, không trộn logic vào nghiệp vụ mua hàng.
- Module riêng cho giải lịch: chế độ hoạt động, lịch âm/dương, ưu tiên và bộ đang hiệu lực. API settings công khai trả kết quả an toàn cùng mốc chuyển tiếp; API admin cập nhật phải giữ kiểm tra quyền hiện có.
- `frontend/src/types/api.ts`, `frontend/src/hooks/useSiteSettings.ts`: hợp đồng cấu hình và tải cài đặt. Chia sẻ dữ liệu ở tầng ứng dụng để không phát sinh nhiều bộ polling theo từng thành phần trang trí.
- Provider lễ hội riêng bên cạnh `frontend/src/context/ThemeContext.tsx`; chỉ quản lý màu, tài nguyên và hiệu ứng. Không đổi tên trường light/dark hay thay localStorage hiện tại.
- `frontend/src/index.css` và thư mục style theo dịp: biến màu/nền/viền/bóng và quy tắc sáng/tối. Rà soát các màu cam/xanh viết trực tiếp, chuyển đúng thành phần cần thiết sang biến giao diện.
- `frontend/src/pages/HomePage.tsx`, các thành phần hero/layout và dashboard: đặt các vùng có thể trang trí. Trang trí không nhận thao tác chuột, không được đọc lặp bởi trình đọc màn hình.
- `frontend/src/pages/admin/AdminSystem.tsx`: thêm điểm vào khu quản lý lễ hội; logic và form nằm trong thành phần mới.
- Tài nguyên tách theo từng dịp và chỉ tải bộ đang dùng. Lỗi cấu hình, ảnh lỗi hoặc tải settings thất bại phải quay về giao diện cơ bản, trang vẫn mua hàng được.

## 7. Responsive, khả năng sử dụng và hiệu năng

- Thiết kế và kiểm tra ở 320, 375, 390, 768, 1024, 1280 và 1536px; thêm màn hình ngang thấp và WebKit.
- Điện thoại giảm số họa tiết, xếp hero/thẻ theo cột, không để trang trí che chữ, nút hỗ trợ hoặc thanh điều hướng.
- Mục tiêu vùng chạm ít nhất 44px; kiểm tra tên gói dài, giá lớn, tài khoản dài, trạng thái lỗi và rỗng.
- Bảo đảm tương phản tối thiểu 4.5:1 cho chữ thường và 3:1 cho chữ lớn; focus bàn phím rõ, trạng thái có chữ/biểu tượng.
- Tôn trọng prefers-reduced-motion, có nút tắt hiệu ứng dễ tìm; dừng hiệu ứng khi tab bị ẩn. Không tự phát nhạc.
- Ưu tiên SVG cho họa tiết đơn giản, WebP/AVIF cho minh họa; khai báo kích thước để tránh nhảy bố cục. Không tải cả bảy bộ cho một lượt xem.
- Ngân sách dự kiến cho phần lễ hội ban đầu: không quá 200KB ảnh/họa tiết nén bổ sung trên mobile, không tính ảnh thương hiệu vốn có. Đo lại LCP/CLS trên cùng điều kiện trước và sau; không chỉ dựa vào máy phát triển nhanh.
- Bảng giao dịch admin tiếp tục thành thẻ ở mobile; bảng lịch sử khách giữ vùng cuộn nội bộ khi cần. Toàn trang không tràn ngang.

## 8. Trình tự làm và đầu ra

1. **Chốt hướng mỹ thuật:** lập bảng màu và phong cách minh họa chung; làm hai mẫu Noel và Tết cho trang chủ desktop/mobile. Đây là hai mẫu để duyệt chất lượng trước khi mở rộng.
2. **Chốt màn hình chức năng:** mẫu danh sách gói, một lịch sử đơn thống nhất, thanh toán QR và chi tiết đơn; thể hiện ít nhất một bản sáng và một bản tối của mỗi loại màn hình.
3. **Thiết kế đủ bảy bộ:** mỗi bộ có hero desktop/mobile, bảng màu sáng/tối, banner, bộ họa tiết, trạng thái nút/thẻ và quy tắc giảm chuyển động. Phân biệt rõ 8/3 với 20/10, Tết với Quốc Khánh.
4. **Xây nền áp dụng giao diện:** tích hợp cấu hình, provider, style và tải tài nguyên từng bộ; chạy thử bằng dữ liệu giả để giữ nguyên giao dịch thật.
5. **Làm quản lý lịch:** tự động, thủ công, tắt; xem trước riêng, kiểm tra chồng lịch, lịch âm và hết hạn override. Chuyển dịp đúng mốc khi mở trang hoặc đến mốc kế tiếp, không cần admin khởi động lại server.
6. **Kiểm thử và bàn giao:** ảnh đối chiếu desktop/mobile, kiểm tra sáng/tối, bàn phím, giảm chuyển động và hiệu năng; hồi quy luồng gói API, Pro thủ công, Coin, QR và hai bảng lịch sử/giao dịch đã thống nhất.

## 9. Điều kiện nghiệm thu

- Có bảy bộ hoàn chỉnh và giao diện cơ bản để quay về; admin xem được bộ hiện tại, dịp tiếp theo và thời điểm chuyển.
- Lịch đúng múi giờ, chuyển năm, các mốc sát 00:00, giao nhau 20/10–Halloween, ngoài mùa và ưu tiên thủ công. Quy tắc kết thúc ngày được chuyển thành mốc đầu ngày kế tiếp để tránh sai giây cuối.
- Khách không phải chọn theme để mua hàng; có thể tắt hiệu ứng, chế độ sáng/tối vẫn hoạt động.
- Không thay đổi giá, quyền lợi, gói dịch vụ hoặc điều kiện xử lý sau thanh toán vì đổi dịp.
- Chuyển giao diện không làm mất form, trạng thái thanh toán hay trang đang xem; chi tiết thanh toán đang mở giữ giao diện đến khi đóng.
- Không thêm mục Spotify hoặc chia lại bảng đơn hàng. Những phần thống nhất ở các yêu cầu trước vẫn giữ nguyên.
- Không có chữ khó đọc, QR bị che, nút không bấm được, trang tràn ngang hoặc lỗi do thiếu tài nguyên.

Tài liệu này lưu thiết kế gốc. Bản triển khai và cách quản lý hiện tại được mô tả tại `seasonal-ui-ux.md`.
